import { fromHalf } from '@engine/colour/half'
import { histogram, vectorscope, waveform, type Histogram, type ScopeImage, type Trace, type Vectors } from '@engine/scopes/scopes'
import { getGpu } from '../gpu/shared'
import { player } from '../playback/player'
import { Observable } from '../state/observable'

/** The picture the scopes read: at most this wide (the Program monitor's picture, scaled down on the GPU). */
const SCOPE_WIDTH = 480
/** While playing, at most this many updates a second. */
const PLAYING_FPS = 20

const SHADER = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var v: V;
  v.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  v.uv = vec2f(p.x, 1.0 - p.y);
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSampleLevel(src, samp, v.uv, 0.0); }
`

let halfTable: Float32Array | null = null
function halves(): Float32Array {
  if (!halfTable) {
    halfTable = new Float32Array(65536)
    for (let i = 0; i < 65536; i++) halfTable[i] = fromHalf(i)
  }
  return halfTable
}

export type ScopeKind = 'waveform' | 'parade' | 'vectorscope' | 'histogram'

export interface ScopeResults {
  image: ScopeImage
  waveform: Trace[]
  parade: Trace[]
  vectors: Vectors
  histogram: Histogram
}

/**
 * The Colour Scopes (M16): while the window is open, each frame the Program monitor shows is
 * scaled down on the GPU and read back (one at a time; frames that come while one is being read
 * are skipped, and the newest is read after it), then the scopes are worked out (scopes.ts).
 */
class ScopesController extends Observable {
  results: ScopeResults | null = null
  waveMode: 'luma' | 'rgb' = 'luma'
  shown: Record<ScopeKind, boolean> = { waveform: true, parade: true, vectorscope: true, histogram: true }
  /** Brightness of the traces (0.5–4). */
  gain = 1
  /** How many pictures the scopes have read (tests). */
  updates = 0
  private open = 0
  private busy = false
  private missed = false
  private lastAt = 0
  private pipeline: GPURenderPipeline | null = null
  private sampler: GPUSampler | null = null
  private target: GPUTexture | null = null
  private device: GPUDevice | null = null
  private readonly tap = (texture: GPUTexture) => this.read(texture)

  /** The window opened (true) or closed. */
  attach(on: boolean): void {
    this.open += on ? 1 : -1
    if (this.open > 0) {
      player.frameTaps.add(this.tap)
      void getGpu().then(({ device }) => {
        this.device = device
        if (player.lastStill) this.read(player.lastStill)
      })
    } else {
      player.frameTaps.delete(this.tap)
      this.results = null
    }
  }

  set(changes: Partial<Pick<ScopesController, 'waveMode' | 'gain'>> & { shown?: Partial<Record<ScopeKind, boolean>> }): void {
    if (changes.waveMode) this.waveMode = changes.waveMode
    if (changes.gain !== undefined) this.gain = Math.min(4, Math.max(0.5, changes.gain))
    if (changes.shown) this.shown = { ...this.shown, ...changes.shown }
    if (this.results && changes.waveMode) this.results = { ...this.results, waveform: waveform(this.results.image, this.waveMode) }
    this.notify()
  }

  private read(texture: GPUTexture): void {
    const device = this.device
    if (!device || this.open <= 0) return
    const now = performance.now()
    if (this.busy || (player.playing && now - this.lastAt < 1000 / PLAYING_FPS)) {
      this.missed = true
      return
    }
    this.busy = true
    this.missed = false
    this.lastAt = now
    const width = Math.min(SCOPE_WIDTH, texture.width)
    const height = Math.max(1, Math.round((width * texture.height) / texture.width))
    if (!this.pipeline) {
      const module = device.createShaderModule({ code: SHADER })
      this.pipeline = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] }, primitive: { topology: 'triangle-list' } })
      this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
    }
    if (!this.target || this.target.width !== width || this.target.height !== height) {
      this.target?.destroy()
      this.target = device.createTexture({ size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
    }
    const bytesPerRow = Math.ceil((width * 8) / 256) * 256
    const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    const encoder = device.createCommandEncoder({ label: 'scopes' })
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: this.target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] })
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: this.sampler! }] }))
    pass.draw(3)
    pass.end()
    encoder.copyTextureToBuffer({ texture: this.target }, { buffer, bytesPerRow }, [width, height])
    device.queue.submit([encoder.finish()])
    void buffer
      .mapAsync(GPUMapMode.READ)
      .then(() => {
        const data = new Uint16Array(buffer.getMappedRange())
        const table = halves()
        const rgb = new Float32Array(width * height * 3)
        const perRow = bytesPerRow / 2
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const s = y * perRow + x * 4
            const d = (y * width + x) * 3
            rgb[d] = table[data[s]!]!
            rgb[d + 1] = table[data[s + 1]!]!
            rgb[d + 2] = table[data[s + 2]!]!
          }
        buffer.destroy()
        const image: ScopeImage = { width, height, rgb }
        this.results = {
          image,
          waveform: this.shown.waveform ? waveform(image, this.waveMode) : [],
          parade: this.shown.parade ? waveform(image, 'rgb') : [],
          vectors: vectorscope(image, 256),
          histogram: histogram(image)
        }
        this.updates++
        this.notify()
      })
      .catch(() => buffer.destroy())
      .finally(() => {
        this.busy = false
        if (this.missed && player.lastStill) this.read(player.lastStill)
      })
  }
}

export const scopesController = new ScopesController()
