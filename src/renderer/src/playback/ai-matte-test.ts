import { matteKey, matteStore } from '@engine/matting/mattes'
import { secondsToTicks, ticksPerFrame } from '@engine/time'
import { moveClips, placeMedia, trimClips } from '@engine/timeline/edits'
import { addMatte, setMatte, setShapeValues } from '@engine/timeline/mask-edits'
import { frameRateOf, type Sequence } from '@engine/project/model'
import { applyAffine, motionMatrix } from '@engine/timeline/motion'
import { getGpu } from '../gpu/shared'
import { mediaController } from '../state/media-controller'
import { projectController } from '../state/project-controller'
import { timelineController } from '../timeline/timeline-controller'
import { workspaceController } from '../state/workspace'
import { Compositor } from './compositor'
import { ExactRenderer } from './exact-render'
import { LayerBuilder } from './layers'
import { matteController } from './matte-controller'
import { exporter } from './exporter'

/**
 * M17 "done when": an AI Matte made through the app on a test clip of a figure crossing a busy
 * room (made once, with its true matte): SAM 2.1's outline on the outline frame, Make Matte, the
 * matte file against the truth on every frame, the matte in the picture (the clip shown only
 * where its matte is) against the truth, and its key: moving the clip keeps the matte, trimming
 * it doesn't, undo finds it again. Fails when AI matting isn't set up (npm run matting-setup).
 */

const s = secondsToTicks
const W = 1280
const H = 720

function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const e = (h >> 10) & 0x1f
  const m = h & 0x3ff
  if (e === 0) return sign * 2 ** -14 * (m / 1024)
  if (e === 31) return m ? NaN : sign * Infinity
  return sign * 2 ** (e - 15) * (1 + m / 1024)
}

/** The composite's brightness (Rec.709 weights), from an rgba16float texture. */
async function readLuma(device: GPUDevice, texture: GPUTexture): Promise<Float32Array> {
  const { width, height } = texture
  const bytesPerRow = Math.ceil((width * 8) / 256) * 256
  const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const half = new Uint16Array(buffer.getMappedRange())
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = y * (bytesPerRow / 2) + x * 4
      out[y * width + x] = 0.2126 * halfToFloat(half[o]!) + 0.7152 * halfToFloat(half[o + 1]!) + 0.0722 * halfToFloat(half[o + 2]!)
    }
  buffer.unmap()
  buffer.destroy()
  return out
}

/** Overlap of two masks (intersection over union), over the pixels `valid` keeps. */
function iou(a: (i: number) => boolean, b: (i: number) => boolean, n: number, valid: (i: number) => boolean = () => true): number {
  let both = 0
  let either = 0
  for (let i = 0; i < n; i++) {
    if (!valid(i)) continue
    const x = a(i)
    const y = b(i)
    if (x && y) both++
    if (x || y) either++
  }
  return either ? both / either : 1
}

export async function aiMatteTest() {
  const reasons: string[] = []
  const run = (command: Parameters<typeof projectController.dispatch>[0]) => {
    if (!projectController.dispatch(command)) throw new Error(`${command.label} failed: ${projectController.lastError}`)
  }
  const status = await matteController.status()
  if (!status.ready) return { verdict: 'fail', reasons: [`AI matting isn't set up: ${status.detail}`] }
  matteController.automatic = true

  const figure = await window.ginosa.snapshot.matteFigure()
  await mediaController.importPaths([figure.video], null)
  for (let i = 0; i < 100 && !projectController.project!.media.some((m) => m.name === 'matte_figure'); i++) await new Promise((r) => setTimeout(r, 100))
  const item = projectController.project!.media.find((m) => m.name === 'matte_figure')
  if (!item) throw new Error('The test clip didn’t import')
  await new Promise((r) => setTimeout(r, 1500))
  const v1 = projectController.project!.sequence.tracks.find((t) => t.kind === 'video')!.id
  run(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: s(4), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const clipId = projectController.project!.sequence.clips.find((c) => c.trackId === v1)!.id
  const clip = () => projectController.project!.sequence.clips.find((c) => c.id === clipId)!
  const settings = projectController.project!.sequence.settings
  // The clip's own mask: it shows only where the person is. Outlined at 2 s (frame 50), the
  // rough shape a rectangle round them (the figure's middle is at 640, 400 in the clip, which
  // is fitted to the frame).
  const k = settings.height / H
  const made = addMatte(clipId, s(2), null, { clipId, effectId: null })
  run(made)
  run(setMatte(made.maskId, made.shapeId, { rough: 'rectangle' }))
  run(setShapeValues(made.maskId, made.shapeId, { position: [settings.width / 2 + 0 * k, 400 * k], size: [360 * k, 600 * k] }, 0))
  const shape = () => projectController.project!.sequence.masks.find((m) => m.id === made.maskId)!.shapes.find((x) => x.id === made.shapeId)!

  // Show Outline: SAM 2.1 on frame 50.
  const t0 = performance.now()
  const outline = await matteController.outline(made.maskId, made.shapeId)
  const outlineSeconds = (performance.now() - t0) / 1000
  const truth50 = await window.ginosa.snapshot.matteTruth(50)
  const outlineIou = outline.width === W ? iou((i) => outline.mask[i]! > 127, (i) => truth50[i]! > 127, W * H) : -1
  const candidates = outline.candidates.map((c, i) => ({ kind: c.kind, chosen: i === outline.chosen, iou: c.mask?.length === W * H ? Math.round(iou((j) => c.mask![j]! > 127, (j) => truth50[j]! > 127, W * H) * 1000) / 1000 : null, score: c.score, inside: c.inside, spill: c.spill, covers: c.covers }))
  if (!(outlineIou >= 0.9)) reasons.push(`the outline on frame 50 overlaps the figure by ${outlineIou.toFixed(3)} (want ≥ 0.9)`)

  // Make Matte.
  if (matteController.stateOf(shape()).kind !== 'none') reasons.push(`before Make Matte its state was ${matteController.stateOf(shape()).kind}, not none`)
  const t1 = performance.now()
  run(setMatte(made.maskId, made.shapeId, { auto: true }))
  await new Promise((r) => setTimeout(r, 200))
  const waiting = matteController.stateOf(shape()).kind
  await matteController.idle()
  const makeSeconds = (performance.now() - t1) / 1000
  const state = matteController.stateOf(shape())
  if (state.kind !== 'ready') return { verdict: 'fail', reasons: [...reasons, `the matte isn't ready: ${JSON.stringify(state)}`], outlineIou, candidates }
  const key = matteKey(projectController.project!.sequence, projectController.project!.media, shape())!
  const file = matteStore.get(key)!
  const score = await window.ginosa.snapshot.scoreMatte(file.path, figure.truth, W, H)
  if (score.frames !== 100) reasons.push(`the matte has ${score.frames} frames, not 100`)
  if (!(score.meanIou >= 0.9)) reasons.push(`the matte overlaps the figure by ${score.meanIou} on average (want ≥ 0.9)`)
  if (!(score.worstIou >= 0.8)) reasons.push(`on frame ${score.worstFrame} the matte overlaps the figure by only ${score.worstIou} (want ≥ 0.8)`)

  // In the picture: the clip where its matte is, against the clip alone (frame-sized at 2/3: its own pixels).
  const { device } = await getGpu()
  const compositor = new Compositor(device)
  compositor.resize(W, H)
  const layers = new LayerBuilder(compositor)
  const renderer = new ExactRenderer(compositor, layers, (m) => mediaController.playablePath(m))
  const frame = ticksPerFrame(frameRateOf(settings))
  const scale = W / settings.width
  const inPicture: Array<{ frame: number; iou: number }> = []
  const unmasked = (sequence: Sequence): Sequence => ({ ...sequence, clips: sequence.clips.map((c) => (c.id === clipId ? { ...c, mask: null } : c)) })
  try {
    for (const f of [5, 50, 95]) {
      const sequence = projectController.project!.sequence
      const media = projectController.project!.media
      const shown = await readLuma(device, await renderer.render(sequence, media, f * frame, null, scale))
      const plain = await readLuma(device, await renderer.render(unmasked(sequence), media, f * frame, null, scale))
      const truth = await window.ginosa.snapshot.matteTruth(f)
      const value = iou((i) => shown[i]! / plain[i]! > 0.5, (i) => truth[i]! > 127, W * H, (i) => plain[i]! > 0.08)
      inPicture.push({ frame: f, iou: Math.round(value * 1000) / 1000 })
      if (!(value >= 0.85)) reasons.push(`on frame ${f} the clip shows where the figure is by ${value.toFixed(3)} (want ≥ 0.85)`)
    }
  } finally {
    renderer.close()
    layers.destroy()
    compositor.destroy()
  }

  // Its key: moving the clip along the timeline keeps the matte; trimming it doesn't; undo finds it.
  run(moveClips({ clipIds: [clipId], delta: s(1), trackOffset: 0, mode: 'overwrite', copy: false }))
  const afterMove = matteController.stateOf(shape()).kind
  if (afterMove !== 'ready') reasons.push(`after moving the clip the matte was ${afterMove}, not ready`)
  run(trimClips({ clipIds: [clipId], edge: 'out', delta: -s(1) }))
  const afterTrim = matteController.stateOf(shape()).kind
  if (afterTrim === 'ready') reasons.push('after trimming the clip the old matte was still shown')
  projectController.undo()
  await new Promise((r) => setTimeout(r, 100))
  const afterUndo = matteController.stateOf(shape()).kind
  if (afterUndo !== 'ready') reasons.push(`after undoing the trim the matte was ${afterUndo}, not ready`)
  const made1 = matteController.made
  await new Promise((r) => setTimeout(r, 2500))
  if (matteController.made !== made1) reasons.push('a matte was made again after the trim was undone')
  // Export makes whatever its masks need: here, nothing.
  const t2 = performance.now()
  await matteController.ensureAll(projectController.project!)
  const ensureMs = Math.round(performance.now() - t2)
  if (ensureMs > 1000) reasons.push(`export waited ${ensureMs} ms for mattes that were ready`)
  projectController.undo()
  timelineController.setPlayhead(s(2))

  return {
    verdict: reasons.length ? 'fail' : 'pass',
    reasons,
    outline: { iou: Math.round(outlineIou * 1000) / 1000, score: outline.score, insideRough: outline.insideRough, seconds: Math.round(outlineSeconds * 10) / 10, candidates },
    make: { seconds: Math.round(makeSeconds * 10) / 10, stateJustAfter: waiting, framesPerSecond: Math.round((100 / makeSeconds) * 100) / 100, notes: state },
    score: { meanIou: score.meanIou, worstIou: score.worstIou, worstFrame: score.worstFrame, meanError: score.meanError },
    inPicture,
    key: { afterMove, afterTrim, afterUndo, ensureMs }
  }
}

/**
 * M17 on real footage (media/test/bgremover_left.mp4: a football match, from your clip's left
 * half): an AI Matte on the ball carrier, outlined at 4 s, scored against the reference matte of
 * everyone recovered from the clip's right half (a background remover's result): how much of the
 * matte is really a player, and how well it matches him while he's in view (frames 10–130; after
 * that he's hidden behind other players, which is reported but not judged). Writes a comparison
 * sheet (renders/ui/aimattereal-compare.png).
 */
export async function aiMatteRealTest() {
  const reasons: string[] = []
  const run = (command: Parameters<typeof projectController.dispatch>[0]) => {
    if (!projectController.dispatch(command)) throw new Error(`${command.label} failed: ${projectController.lastError}`)
  }
  const status = await matteController.status()
  if (!status.ready) return { verdict: 'fail', reasons: [`AI matting isn't set up: ${status.detail}`] }
  matteController.automatic = true
  const file = (await window.ginosa.snapshot.testMedia()).find((f) => f.endsWith('bgremover_left.mp4'))
  if (!file) return { verdict: 'fail', reasons: ['media/test/bgremover_left.mp4 is missing'] }
  await mediaController.importPaths([file], null)
  for (let i = 0; i < 100 && !projectController.project!.media.some((m) => m.name === 'bgremover_left'); i++) await new Promise((r) => setTimeout(r, 100))
  const item = projectController.project!.media.find((m) => m.name === 'bgremover_left')
  if (!item) throw new Error('The clip didn’t import')
  await new Promise((r) => setTimeout(r, 1500))
  const v1 = projectController.project!.sequence.tracks.find((t) => t.kind === 'video')!.id
  run(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: s(8), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const clip = projectController.project!.sequence.clips.find((c) => c.trackId === v1)!
  // The ball carrier at 4 s (frame 100): x 155–435, y 140–560 of the 800 × 600 clip, placed by its Motion.
  const toFrame = motionMatrix(clip.motion)
  const centre = applyAffine(toFrame, 295, 350)
  const k = clip.motion.scale / 100
  const made = addMatte(clip.id, s(4), null, { clipId: clip.id, effectId: null })
  run(made)
  run(setMatte(made.maskId, made.shapeId, { rough: 'rectangle' }))
  run(setShapeValues(made.maskId, made.shapeId, { position: [centre.x, centre.y], size: [280 * k, 420 * k] }, 0))
  const shape = () => projectController.project!.sequence.masks.find((m) => m.id === made.maskId)!.shapes.find((x) => x.id === made.shapeId)!
  const outline = await matteController.outline(made.maskId, made.shapeId)
  const t1 = performance.now()
  run(setMatte(made.maskId, made.shapeId, { auto: true }))
  await new Promise((r) => setTimeout(r, 200))
  await matteController.idle()
  const seconds = (performance.now() - t1) / 1000
  const state = matteController.stateOf(shape())
  if (state.kind !== 'ready') return { verdict: 'fail', reasons: [`the matte isn't ready: ${JSON.stringify(state)}`] }
  const key = matteKey(projectController.project!.sequence, projectController.project!.media, shape())!
  const score = await window.ginosa.snapshot.scoreReference(matteStore.get(key)!.path, [40, 70, 100, 130, 160, 190])
  if (!(score.meanPrecision !== null && score.meanPrecision >= 0.95)) reasons.push(`on average ${score.meanPrecision} of the matte is really a player (want ≥ 0.95)`)
  // He's in clear view from frame 10 to 130; after that he goes behind other players (reported, not judged).
  const median = (values: Array<number | null>) => {
    const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b)
    return v.length ? v[Math.floor(v.length / 2)]! : null
  }
  const inView = median(score.personIou.slice(10, 131))
  const hidden = median(score.personIou.slice(150))
  if (!(inView !== null && inView >= 0.85)) reasons.push(`while he's in view the matte matches him by ${inView} (median; want ≥ 0.85)`)
  timelineController.setPlayhead(s(4))
  return {
    verdict: reasons.length ? 'fail' : 'pass',
    reasons,
    outline: { chosen: outline.chosen, candidates: outline.candidates.map((c) => ({ kind: c.kind, score: c.score, inside: c.inside, spill: c.spill, covers: c.covers })) },
    make: { seconds: Math.round(seconds * 10) / 10, framesPerSecond: Math.round((200 / seconds) * 100) / 100, notes: state },
    inView: { frames: '10–130', medianIou: inView },
    hidden: { frames: '150–199', medianIou: hidden },
    score
  }
}

/** Picks an option in a <select> as a person would (React sees the change). */
function choose(select: HTMLSelectElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

const until = async (test: () => boolean, ms: number, what: string) => {
  const started = performance.now()
  while (!test()) {
    if (performance.now() - started > ms) throw new Error(`${what} didn’t happen in ${ms / 1000} s`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.matte-settings button')].find((b) => b.textContent?.trim() === label) ?? null

/**
 * M17 through the interface: on the football clip, Effect Controls › Mask › New AI Matte on the
 * clip (where it shows), the rough shape as a rectangle round the ball carrier, Show Outline
 * (SAM 2.1's outline on the Program monitor), Make Matte (clicked), and its status. Ends with
 * the outline shown over the matted clip, for the screenshot.
 */
export async function aiMatteUiTest() {
  const reasons: string[] = []
  const status = await matteController.status()
  if (!status.ready) return { verdict: 'fail', reasons: [`AI matting isn't set up: ${status.detail}`] }
  matteController.automatic = true
  const file = (await window.ginosa.snapshot.testMedia()).find((f) => f.endsWith('bgremover_left.mp4'))
  if (!file) return { verdict: 'fail', reasons: ['media/test/bgremover_left.mp4 is missing'] }
  await mediaController.importPaths([file], null)
  await until(() => projectController.project!.media.some((m) => m.name === 'bgremover_left'), 10_000, 'Importing the clip')
  await new Promise((r) => setTimeout(r, 1500))
  const item = projectController.project!.media.find((m) => m.name === 'bgremover_left')!
  const v1 = projectController.project!.sequence.tracks.find((t) => t.kind === 'video')!.id
  projectController.dispatch(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: s(8), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const clip = () => projectController.project!.sequence.clips.find((c) => c.trackId === v1)!
  timelineController.select([clip().id], 'replace')
  timelineController.setPlayhead(s(4))
  workspaceController.open('effect-controls')
  await new Promise((r) => setTimeout(r, 600))

  // Effect Controls › the clip's Mask (where it shows) › New AI Matte.
  const select = document.querySelector<HTMLSelectElement>('.fx-mask-row select')
  if (!select) return { verdict: 'fail', reasons: ['Effect Controls has no Mask menu for the clip'] }
  const offered = [...select.options].some((o) => o.value === '__matte')
  if (!offered) reasons.push('the Mask menu doesn’t offer New AI Matte')
  choose(select, '__matte')
  await until(() => clip().mask !== null, 3000, 'New AI Matte')
  const maskId = clip().mask!.id
  const mask = () => projectController.project!.sequence.masks.find((m) => m.id === maskId)!
  const shape = () => mask().shapes[0]!
  if (shape().kind !== 'matte' || shape().matte?.clipId !== clip().id) reasons.push(`New AI Matte made a ${shape().kind}, not an AI Matte following the clip`)
  workspaceController.open('masks')
  workspaceController.focus('masks')
  await until(() => document.querySelector('.matte-settings') !== null, 3000, 'The Masks window showing the AI Matte’s settings')

  // A rectangle round the ball carrier (x 155–435, y 140–560 of the clip, placed by its Motion).
  const rough = document.querySelector<HTMLSelectElement>('.matte-settings select')!
  choose(rough, 'rectangle')
  await until(() => shape().matte?.rough === 'rectangle', 2000, 'Choosing a rectangle')
  const centre = applyAffine(motionMatrix(clip().motion), 295, 350)
  const k = clip().motion.scale / 100
  projectController.dispatch(setShapeValues(maskId, shape().id, { position: [centre.x, centre.y], size: [280 * k, 420 * k] }, s(4)))
  if (matteController.stateOf(shape()).kind !== 'none') reasons.push(`before Make Matte it said ${matteController.stateOf(shape()).kind}`)

  // Show Outline.
  button('Show Outline')?.click()
  await until(() => matteController.showing?.busy === false, 120_000, 'Show Outline')
  if (matteController.showing?.error) reasons.push(`Show Outline failed: ${matteController.showing.error}`)
  await new Promise((r) => setTimeout(r, 300))
  const drawn = document.querySelector('.mask-overlay .matte-outline') !== null
  if (!drawn) reasons.push('the outline isn’t drawn on the Program monitor')

  // Make Matte.
  const make = button('Make Matte')
  if (!make || make.disabled) reasons.push('Make Matte isn’t there to click')
  make?.click()
  await until(() => shape().matte?.auto === true, 2000, 'Make Matte')
  await new Promise((r) => setTimeout(r, 2500))
  const during = matteController.stateOf(shape()).kind
  const stop = button('Stop') !== null
  if (during !== 'making' || !stop) reasons.push(`while making it said ${during}${stop ? '' : ', with no Stop button'}`)
  await matteController.idle()
  await new Promise((r) => setTimeout(r, 500))
  const text = document.querySelector('.matte-settings .bake-status')?.textContent ?? ''
  if (!/Matte ready: 200 frames/.test(text)) reasons.push(`the status says “${text}”, not that the matte is ready`)
  const ecText = document.querySelector('.fx-mask-row + .bake-status')?.textContent ?? ''
  if (!/Matte ready/.test(ecText)) reasons.push(`Effect Controls says “${ecText}” under the Mask menu`)
  const followDisabled = document.querySelector<HTMLInputElement>('.fx-mask-row .mod-check:nth-of-type(2) input')?.disabled

  // Export: the clip only where its matte is, over black (the clip is fitted to the middle of the frame).
  const out = (await window.ginosa.snapshot.exportPath('aimatte.mov'))!
  const exported = await exporter.run(projectController.project!, { format: 'prores-422hq', container: 'mov', bitrateMbps: 40, keyframeSeconds: 1 }, out)
  let exportCheck: Awaited<ReturnType<typeof window.ginosa.snapshot.checkMatteExport>> | null = null
  if (!exported) reasons.push(`the export didn’t finish: ${exporter.state.kind === 'failed' ? exporter.state.error : exporter.state.kind}`)
  else {
    const key = matteKey(projectController.project!.sequence, projectController.project!.media, shape())!
    const w = Math.round(800 * (clip().motion.scale / 100))
    const h = Math.round(600 * (clip().motion.scale / 100))
    const crop = `${w}:${h}:${Math.round(clip().motion.positionX - w / 2)}:${Math.round(clip().motion.positionY - h / 2)}`
    exportCheck = await window.ginosa.snapshot.checkMatteExport(out, file, matteStore.get(key)!.path, crop, 800, 600)
    if (exportCheck.frames !== 200) reasons.push(`the export check compared ${exportCheck.frames} frames, not 200`)
    if (!(exportCheck.worstError <= 0.02)) reasons.push(`on frame ${exportCheck.worstFrame} the export differs from the clip × its matte by ${exportCheck.worstError} (want ≤ 0.02)`)
    if (!(exportCheck.outsideMean <= 0.01)) reasons.push(`where the matte is empty the export is ${exportCheck.outsideMean} bright, not black`)
  }
  // The picture: the clip shown only where the ball carrier is, with his outline over it.
  timelineController.setPlayhead(s(4))
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, offered, drawn, during, status: text, effectControls: ecText, followClipOff: followDisabled, export: exportCheck }
}
