import { lookLutFiles } from '@engine/colour/look-lut'
import { matteInputSequence, matteKey, matteKeyTime, matteSize, matteSourceSize, matteSpan, matteStore, roughInSource, type ReadyMatte } from '@engine/matting/mattes'
import type { MaskShape } from '@engine/masks/types'
import { DEFAULT_COLOUR, type MediaItem } from '@engine/project/media'
import { frameRateOf, type Clip, type Project, type Sequence } from '@engine/project/model'
import { ticksPerFrame } from '@engine/time'
import { maskUsers } from '@engine/timeline/mask-edits'
import type { MatteFile, MatteOutline, MatteProgress, MattingStatus } from '@shared/ipc'
import { getGpu } from '../gpu/shared'
import { mediaController } from '../state/media-controller'
import { Observable } from '../state/observable'
import { projectController } from '../state/project-controller'
import { Compositor } from './compositor'
import { ExactRenderer } from './exact-render'
import { LayerBuilder } from './layers'

/**
 * AI Matte (M17, decision 136) in the interface: making a shape's matte (one at a time, in the
 * background) and the ready mattes the render plan draws. A matte is made when Make Matte is
 * pressed, and from then on again after an edit that changes it (its key: the clip's media,
 * trim and speed, its Motion and the rough shape on the outline's frame, the quality), once edits
 * have paused for 1.5 s; meanwhile the rough shape stands in. Mattes stay in the project's cache,
 * so going back (undo) finds the earlier one ready. Export makes any a mask it uses still needs.
 */

export type MatteState =
  | { kind: 'ready'; frames: number; outline?: { score: number; insideRough: number }; seconds?: number }
  /** Not made (Make Matte hasn't been pressed, or an edit changed it and it isn't remade automatically). */
  | { kind: 'none' }
  | { kind: 'waiting' }
  | { kind: 'making'; stage: 'rendering' | MatteProgress['stage']; fraction: number; done: number; frames: number }
  | { kind: 'failed'; error: string }
  | { kind: 'unavailable'; detail: string }

/** SAM 2.1's outline on the outline frame (Show Outline): at the working size, in the clip's own picture. */
export interface ShownOutline {
  key: string
  width: number
  height: number
  mask: Uint8Array
  score: number
  insideRough: number
  /** Every outline SAM offered, and which was chosen (tests compare them). */
  candidates: NonNullable<MatteOutline['candidates']>
  chosen: number
}

interface Wanted {
  key: string
  maskId: string
  shapeId: string
}

const QUIET_MS = 1500
const clean = (message: string) => message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** The matte file as a media item the players can open (never in the project's media). */
export function matteItem(file: MatteFile): MediaItem {
  return {
    id: `matte:${file.key}`,
    name: 'AI Matte',
    kind: 'video',
    path: file.path,
    fingerprint: { size: file.size, mtimeMs: 0, sample: file.key },
    info: file.info,
    binId: null,
    importedAt: '',
    marks: { in: null, out: null },
    colour: DEFAULT_COLOUR
  }
}

class Cancelled extends Error {}

/** Every AI Matte shape in the sequence, with its mask. */
function matteShapes(sequence: Sequence): Array<{ maskId: string; shape: MaskShape }> {
  return sequence.masks.flatMap((m) => m.shapes.filter((s) => s.kind === 'matte' && s.matte).map((shape) => ({ maskId: m.id, shape })))
}

/** Reads a composite back as 8-bit RGBA (as it is: display values, no display transform). */
class RgbaReader {
  private readonly target: GPUTexture
  private readonly buffer: GPUBuffer
  private readonly bytesPerRow: number

  constructor(
    private readonly device: GPUDevice,
    private readonly compositor: Compositor,
    readonly width: number,
    readonly height: number
  ) {
    this.target = device.createTexture({ size: [width, height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
    this.bytesPerRow = Math.ceil((width * 4) / 256) * 256
    this.buffer = device.createBuffer({ size: this.bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  }

  async read(texture: GPUTexture): Promise<Uint8Array> {
    this.compositor.copy(texture, this.target)
    const encoder = this.device.createCommandEncoder()
    encoder.copyTextureToBuffer({ texture: this.target }, { buffer: this.buffer, bytesPerRow: this.bytesPerRow }, [this.width, this.height])
    this.device.queue.submit([encoder.finish()])
    await this.buffer.mapAsync(GPUMapMode.READ)
    const mapped = new Uint8Array(this.buffer.getMappedRange())
    const out = new Uint8Array(this.width * this.height * 4)
    for (let y = 0; y < this.height; y++) out.set(mapped.subarray(y * this.bytesPerRow, y * this.bytesPerRow + this.width * 4), y * this.width * 4)
    this.buffer.unmap()
    return out
  }

  destroy(): void {
    this.target.destroy()
    this.buffer.destroy()
  }
}

/** The rough shape filled in (255 inside), at the working size. */
function roughRaster(polygon: Float32Array, width: number, height: number): Uint8Array {
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  for (let i = 0; i < polygon.length; i += 2) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, polygon[i]!, polygon[i + 1]!)
  ctx.closePath()
  ctx.fill()
  const pixels = ctx.getImageData(0, 0, width, height).data
  const out = new Uint8Array(width * height)
  for (let i = 0; i < out.length; i++) out[i] = pixels[i * 4]! > 127 ? 255 : 0
  return out
}

class MatteController extends Observable {
  private projectId: string | null = null
  private timer: number | null = null
  /** The matte being made; `forExport`: made because an export needs it (not for Make Matte). */
  private running: { key: string; id: string | null; cancelled: boolean; forExport: boolean } | null = null
  /** Show Outline: the shape whose outline is shown on the Program monitor, and whether it's being worked out. */
  showing: { shapeId: string; busy: boolean; error: string | null } | null = null
  private progress = new Map<string, MatteState>()
  private failed = new Map<string, string>()
  private available: MattingStatus | null = null
  private waiters: Array<() => void> = []
  private outlines = new Map<string, ShownOutline>()
  /** What each ready matte's making noted: SAM 2.1's outline and how long it took. */
  private notes = new Map<string, { outline?: { score: number; insideRough: number }; seconds?: number }>()
  /** Mattes made since the app started (tests). */
  made = 0
  /** Turned off by tests that make mattes by hand. */
  automatic = true

  constructor() {
    super()
    const schedule = () => this.schedule()
    projectController.subscribe(schedule)
    window.ginosa.matting.onProgress((p: MatteProgress) => {
      const running = this.running
      if (!running || running.id !== p.id) return
      // Rendering and matting go on together; matting is most of the time.
      const fraction = p.stage === 'matting' || p.stage === 'encoding' ? 0.05 + (0.93 * p.done) / Math.max(1, p.frames) : 0.02
      this.progress.set(running.key, { kind: 'making', stage: p.stage, fraction: p.stage === 'encoding' ? 0.98 : fraction, done: p.done, frames: p.frames })
      this.notify()
    })
  }

  /** The key of a shape's matte now (null: its clip is gone). */
  keyOf(shape: MaskShape): string | null {
    const project = projectController.project
    return project ? matteKey(project.sequence, project.media, shape) : null
  }

  /** What a shape's matte is doing, for the Masks window and Effect Controls. */
  stateOf(shape: MaskShape): MatteState {
    const key = this.keyOf(shape)
    if (!key) return { kind: 'failed', error: 'The clip it follows is gone' }
    const ready = matteStore.get(key)
    if (ready) return { kind: 'ready', frames: ready.frames, ...this.notes.get(key) }
    const failure = this.failed.get(key)
    if (failure) return { kind: 'failed', error: failure }
    const progress = this.progress.get(key)
    if (progress) return progress
    if (this.available && !this.available.ready) return { kind: 'unavailable', detail: this.available.detail ?? 'AI matting isn’t set up' }
    return shape.matte?.auto ? { kind: 'waiting' } : { kind: 'none' }
  }

  async status(): Promise<MattingStatus> {
    this.available ??= await window.ginosa.matting.status()
    return this.available
  }

  async refreshStatus(): Promise<void> {
    this.available = null
    await this.status()
    this.notify()
  }

  /** Runs the matting setup (npm run matting-setup's script); resolves with its exit code. */
  async setUp(onLine: (line: string) => void = () => undefined): Promise<number> {
    const stop = window.ginosa.matting.onLine(onLine)
    try {
      const code = await window.ginosa.matting.setUp()
      this.available = null
      await this.status()
      this.failed.clear()
      this.notify()
      this.schedule(0)
      return code
    } finally {
      stop()
    }
  }

  /** Tries again after a failure. */
  retry(shape: MaskShape): void {
    const key = this.keyOf(shape)
    if (key) this.failed.delete(key)
    this.notify()
    this.schedule(0)
  }

  /** The mattes to make now: those Make Matte was pressed for (or, with `all`, every one a mask in use needs). */
  private wanted(project: Project, all = false): Wanted[] {
    const sequence = project.sequence
    const out: Wanted[] = []
    for (const { maskId, shape } of matteShapes(sequence)) {
      if (!all && !shape.matte!.auto) continue
      if (all && maskUsers(sequence, maskId).length === 0) continue
      const key = matteKey(sequence, project.media, shape)
      if (key && !out.some((w) => w.key === key)) out.push({ key, maskId, shapeId: shape.id })
    }
    return out
  }

  private schedule(delay = QUIET_MS): void {
    const project = projectController.project
    if ((project?.id ?? null) !== this.projectId) this.openProject(project)
    if (this.timer !== null) window.clearTimeout(this.timer)
    // A matte nobody wants any more (its key changed, or Make Matte was turned off) stops now.
    const running = this.running
    if (running && project && !this.wanted(project, running.forExport).some((w) => w.key === running.key)) this.cancelRunning()
    this.notify()
    if (!this.automatic) return
    this.timer = window.setTimeout(() => {
      this.timer = null
      void this.next()
    }, delay)
  }

  private openProject(project: Project | null): void {
    this.cancelRunning()
    matteStore.clear()
    this.progress.clear()
    this.failed.clear()
    this.outlines.clear()
    this.projectId = project?.id ?? null
    if (!project) return
    void window.ginosa.matting.list(project.id).then((files) => {
      if (this.projectId !== project.id) return
      for (const file of files) this.record(file)
      this.notify()
    }, () => undefined)
  }

  private record(file: MatteFile): ReadyMatte {
    const matte: ReadyMatte = { key: file.key, path: file.path, item: matteItem(file), frames: file.frames }
    matteStore.set(matte)
    this.notes.set(file.key, { outline: file.outline, seconds: file.seconds })
    return matte
  }

  /** Lists the project's mattes again (the Cache window deleted them). */
  reload(): void {
    const project = projectController.project
    this.projectId = null
    this.openProject(project)
    this.schedule()
  }

  private cancelRunning(): void {
    const running = this.running
    if (!running) return
    running.cancelled = true
    if (running.id) void window.ginosa.matting.cancel(running.id).catch(() => undefined)
    this.progress.delete(running.key)
  }

  /** Stops the matte being made for this shape, if it's being made. */
  cancel(shape: MaskShape): void {
    const key = this.keyOf(shape)
    if (key && this.running?.key === key) this.cancelRunning()
    this.notify()
  }

  private async next(): Promise<void> {
    const project = projectController.project
    if (!project || this.running) return
    const todo = this.wanted(project).filter((w) => !matteStore.get(w.key) && !this.failed.has(w.key))
    if (todo.length === 0 || !(await this.status()).ready) {
      this.notify()
      this.waiters.splice(0).forEach((w) => w())
      return
    }
    await this.make(project, todo[0]!).catch(() => undefined)
    this.schedule(0)
  }

  /** Makes every matte the project's masks use (export waits for this); rejects when one can't be made. */
  async ensureAll(project: Project): Promise<void> {
    for (;;) {
      const todo = this.wanted(project, true).filter((w) => !matteStore.get(w.key))
      if (todo.length === 0) return
      const status = await this.status()
      if (!status.ready) throw new Error(`AI Matte: ${status.detail ?? 'AI matting isn’t set up'}`)
      const failure = todo.map((w) => this.failed.get(w.key)).find(Boolean)
      if (failure) throw new Error(`AI Matte failed: ${failure}`)
      if (this.running) {
        await new Promise<void>((resolve) => this.waiters.push(resolve))
        continue
      }
      await this.make(project, todo[0]!, true)
    }
  }

  /** The clip, its source size, the working size and the input sequence for a shape's matte. */
  private prepare(project: Project, shape: MaskShape) {
    const sequence = project.sequence
    const settings = shape.matte
    const clip = settings && sequence.clips.find((c) => c.id === settings.clipId && c.kind === 'video' && !c.adjustment)
    if (!settings || !clip) throw new Error('The clip it follows is gone')
    const source = matteSourceSize(sequence, project.media, clip)
    const size = matteSize(source, settings.quality)
    const span = matteSpan(sequence, clip, settings)
    if (span.frames === 0) throw new Error('Its clip has no frames')
    const polygon = roughInSource(sequence, clip, shape, size, source)
    if (!polygon || polygon.length < 6) throw new Error('Its rough shape is empty')
    return { sequence, settings, clip, source, size, span, rough: roughRaster(polygon, size.width, size.height), input: matteInputSequence(sequence, clip, source) }
  }

  /** A renderer for the clip alone at the working size, and an 8-bit reader. */
  private async renderer(project: Project, input: Sequence, size: { width: number; height: number }) {
    const { device } = await getGpu()
    const compositor = new Compositor(device)
    compositor.resize(size.width, size.height)
    const layers = new LayerBuilder(compositor)
    const renderer = new ExactRenderer(compositor, layers, (m) => mediaController.playablePath(m))
    const reader = new RgbaReader(device, compositor, size.width, size.height)
    for (const m of project.media) if (m.colour.lut) await layers.loadLut(m.colour.lut.file)
    for (const file of lookLutFiles(input)) await layers.loadLookLut(file)
    return {
      renderer,
      reader,
      close: () => {
        renderer.close()
        reader.destroy()
        layers.destroy()
        compositor.destroy()
      }
    }
  }

  /** Show Outline: SAM 2.1's outline of the person in the rough shape, on the outline frame. */
  async outline(maskId: string, shapeId: string): Promise<ShownOutline> {
    const project = projectController.project
    const shape = project?.sequence.masks.find((m) => m.id === maskId)?.shapes.find((s) => s.id === shapeId)
    if (!project || !shape) throw new Error('That shape is gone')
    const key = matteKey(project.sequence, project.media, shape)
    const cached = key ? this.outlines.get(shapeId) : undefined
    if (cached && cached.key === key) return cached
    const status = await this.status()
    if (!status.ready) throw new Error(status.detail ?? 'AI matting isn’t set up')
    const { sequence, clip, source, size, rough, input, settings } = this.prepare(project, shape)
    const r = await this.renderer(project, input, size)
    try {
      const texture = await r.renderer.render(input, project.media, matteKeyTime(sequence, clip, settings), null, size.width / source.width)
      const frame = await r.reader.read(texture)
      const result = await window.ginosa.matting.outline(size.width, size.height, frame, rough)
      if (!result.ok || !result.mask) throw new Error(result.error ?? 'SAM 2.1 found no outline')
      const shown: ShownOutline = { key: key!, width: size.width, height: size.height, mask: result.mask, score: result.score ?? 0, insideRough: result.insideRough ?? 0, candidates: result.candidates ?? [], chosen: result.chosen ?? 0 }
      this.outlines.set(shapeId, shown)
      this.notify()
      return shown
    } catch (error) {
      throw new Error(clean((error as Error).message))
    } finally {
      r.close()
    }
  }

  /** Show Outline: works SAM's outline out (if it isn't yet) and shows it on the Program monitor. */
  async showOutline(maskId: string, shapeId: string): Promise<void> {
    this.showing = { shapeId, busy: true, error: null }
    this.notify()
    try {
      await this.outline(maskId, shapeId)
      if (this.showing?.shapeId === shapeId) this.showing = { shapeId, busy: false, error: null }
    } catch (error) {
      if (this.showing?.shapeId === shapeId) this.showing = { shapeId, busy: false, error: (error as Error).message }
    }
    this.notify()
  }

  hideOutline(): void {
    this.showing = null
    this.notify()
  }

  /** The outline shown for a shape, if it's still its rough shape's (Show Outline). */
  shownOutline(shape: MaskShape): ShownOutline | null {
    const o = this.outlines.get(shape.id)
    return o && o.key === this.keyOf(shape) ? o : null
  }

  /** Makes one matte: renders the clip's frames into the main process, which mattes and writes it. */
  async make(project: Project, wanted: Wanted, forExport = false): Promise<ReadyMatte> {
    const running = { key: wanted.key, id: null as string | null, cancelled: false, forExport }
    this.running = running
    const check = () => {
      if (running.cancelled) throw new Cancelled()
    }
    const set = (state: MatteState) => {
      if (running.cancelled) return
      this.progress.set(wanted.key, state)
      this.notify()
    }
    set({ kind: 'making', stage: 'rendering', fraction: 0, done: 0, frames: 0 })
    let close = () => undefined as void
    try {
      const shape = project.sequence.masks.find((m) => m.id === wanted.maskId)?.shapes.find((s) => s.id === wanted.shapeId)
      if (!shape) throw new Error('That shape is gone')
      const { sequence, size, source, span, rough, input } = this.prepare(project, shape)
      const id = await window.ginosa.matting.begin({ projectId: project.id, key: wanted.key, width: size.width, height: size.height, rate: frameRateOf(sequence.settings), frames: span.frames, keyFrame: span.key, rough })
      running.id = id
      if (running.cancelled) {
        await window.ginosa.matting.cancel(id).catch(() => undefined)
        throw new Cancelled()
      }
      const r = await this.renderer(project, input, size)
      close = r.close
      const frame = ticksPerFrame(frameRateOf(sequence.settings))
      for (let i = 0; i < span.frames; i++) {
        check()
        const texture = await r.renderer.render(input, project.media, span.start + i * frame, null, size.width / source.width)
        const bytes = await r.reader.read(texture)
        check()
        await window.ginosa.matting.frame(id, i, bytes)
      }
      check()
      const file = await window.ginosa.matting.finish(id)
      check()
      const matte = this.record(file)
      this.made++
      this.progress.delete(wanted.key)
      this.notify()
      return matte
    } catch (error) {
      this.progress.delete(wanted.key)
      if (!(error instanceof Cancelled) && !running.cancelled) {
        this.failed.set(wanted.key, clean((error as Error).message))
        this.notify()
      }
      throw error
    } finally {
      close()
      if (this.running === running) this.running = null
    }
  }

  /** Waits until nothing is being made or waiting to be (tests). */
  async idle(timeoutMs = 600_000): Promise<void> {
    const started = performance.now()
    while (performance.now() - started < timeoutMs) {
      const project = projectController.project
      const todo = project ? this.wanted(project).filter((w) => !matteStore.get(w.key) && !this.failed.has(w.key)) : []
      if (!this.running && this.timer === null && (todo.length === 0 || (this.available && !this.available.ready))) return
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error('Matting didn’t finish in time')
  }

  /** Whether a clip has a matte being made now (the timeline can show it). */
  makingFor(clip: Clip): boolean {
    const project = projectController.project
    if (!project || !this.running) return false
    return matteShapes(project.sequence).some(({ shape }) => shape.matte!.clipId === clip.id && matteKey(project.sequence, project.media, shape) === this.running!.key)
  }
}

export const matteController = new MatteController()
