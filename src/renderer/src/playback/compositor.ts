import { BLEND_MODES, type BlendMode } from '@engine/project/model'
import { toHalf } from '@engine/colour/half'
import type { Affine } from '@engine/timeline/motion'
import type { Matrix3 } from '@engine/colour/colour'
import type { EffectClock, EffectManifest, ParamValue } from '@engine/effects/types'
import blendSource from './blend.wgsl?raw'
import compositeSource from './composite.wgsl?raw'
import maskSource from './mask.wgsl?raw'
import { effectShaderSource, maskAa, packData, packFrame, packParams, prepassShaderSource } from './effect-shader'
import { invertAffine } from '@engine/timeline/motion'

const shaderSource = `${blendSource}\n${compositeSource}\n${maskSource}`

/** A shared mask packed for the GPU (packMask), and whether its outside is used instead. */
export interface GpuMask {
  data: Float32Array
  parts: number
  invert: boolean
  /** The frame (sequence size) it's drawn on. */
  frame: { width: number; height: number }
  /**
   * Follow clip (decision 58): the clip's source pixels → mask pixels (where the clip sits
   * with its default Motion), so the mask moves with the clip's Motion. Null: the mask
   * stays on the frame.
   */
  onClip?: Affine | null
}

/** An effect ready to run: its manifest, values, and the shared Mix (0–1) and blend mode. */
export interface GpuEffect {
  manifest: EffectManifest
  params: Record<string, ParamValue>
  mix: number
  blend: BlendMode
  /** Where it shows (null: everywhere). */
  mask: GpuMask | null
  /** Stateful effects: their state from the frame before, and where this frame's goes. */
  state?: EffectState | null
  /** The effect's LUT (decision 77), a cube over 0–1, when it has one and it's loaded. */
  lut?: GpuLut | null
  /** Stateful effects: frames since the latest cut beneath an adjustment layer (or since the reset on a clip). */
  sinceCut?: number
  /** The frame and beat being rendered (M11), for effects that read the clock. */
  clock?: EffectClock
  /** Motion transfer (M14): the key of the motion source steps this effect reads (none: its own picture's motion). */
  motionKey?: string
}

/** A stateful effect's state, as one pass sees it (temporal.ts keeps it between frames). */
export interface EffectState {
  /** Frames since the reset. */
  frames: number
  /** This frame's output, if it's already kept exactly (a checkpoint, or the frame just rendered): no need to run the effect. */
  kept(width: number, height: number): GPUTexture | null
  /** The effect's output on the frame before, for a pass this size; null on the first frame (or if none is kept). */
  previous(width: number, height: number): GPUTexture | null
  /** An image a pass kept with the frame before's state (M14), by slot; null on the first frame. Call after `previous`. */
  previousKept(slot: 0 | 1): GPUTexture | null
  /** Keeps this frame's output, and the images its passes keep (copied within the same command encoder). */
  commit(encoder: GPUCommandEncoder, output: GPUTexture, extras?: Array<GPUTexture | null>): void
}

/** One layer to composite: a decoded frame or a still, how it's placed, and how it blends. */
export interface CompositeLayer {
  source: { kind: 'video'; frame: VideoFrame } | { kind: 'image'; texture: GPUTexture }
  /** Sequence pixel -> source pixel (as displayed). */
  inverse: Affine
  /** Source size as displayed (after rotation metadata). */
  width: number
  height: number
  /** Clockwise quarter turns from stored to displayed pixels. */
  rotation: number
  opacity: number
  blend: BlendMode
  colour: LayerColour
  /** The clip's effects (switched-on ones only), run on its own pixels before Motion. */
  effects?: GpuEffect[]
  /** Where the clip shows (decision 51): outside its mask it's transparent. Null: everywhere. */
  mask?: GpuMask | null
  /**
   * The performance slider (M18): how large the clip is shown, as a part of its own size. Its
   * effects then run at that size (times the playback resolution), never larger than without it.
   */
  shownScale?: number
}

/** An adjustment layer: effects on everything composited so far, blended back with opacity and mode. */
export interface AdjustmentStep {
  kind: 'adjustment'
  effects: GpuEffect[]
  opacity: number
  blend: BlendMode
  /** Where the layer applies (null: everywhere). */
  mask: GpuMask | null
}

/**
 * Motion transfer (M14): a clip on an effect's motion source track. It isn't composited:
 * the effect whose key it carries reads it (with any others of the same key, drawn in order
 * over black), placed in that effect's own pixels.
 */
export interface MotionStep {
  kind: 'motion'
  key: string
  layer: CompositeLayer
}

/**
 * AI Matte (M17): a ready matte's frame, placed where its clip is. It isn't composited: it goes
 * into `channel` of the frame's matte picture, which masks of kind 'matte' read, with its shape's
 * Feather and Expansion (frame pixels). Matte steps come first.
 */
export interface MatteStep {
  kind: 'matte'
  channel: number
  feather: number
  expansion: number
  layer: CompositeLayer
}

export type CompositeStep = CompositeLayer | AdjustmentStep | MotionStep | MatteStep

function isAdjustment(step: CompositeStep): step is AdjustmentStep {
  return (step as AdjustmentStep).kind === 'adjustment'
}

function isMotion(step: CompositeStep): step is MotionStep {
  return (step as MotionStep).kind === 'motion'
}

function isMatte(step: CompositeStep): step is MatteStep {
  return (step as MatteStep).kind === 'matte'
}

/** How a layer's pixels become working (Rec.709 code) values. */
export interface LayerColour {
  /** True when Chromium applied the Mac video display transform on import (undone here). */
  undoMacDisplay: boolean
  conversion: { kind: 'none' } | { kind: 'apple-log'; gamut: Matrix3 } | { kind: 'lut'; lut: GpuLut } | { kind: 'hdr'; transfer: 'hlg' | 'pq' }
}

export interface GpuLut {
  texture: GPUTexture
  size: number
  min: [number, number, number]
  max: [number, number, number]
}

const LAYER_BYTES = 192
const UNIFORM_BYTES = 256
const NO_COLOUR: LayerColour = { undoMacDisplay: false, conversion: { kind: 'none' } }

/**
 * Compiled shaders and pipelines, shared by every compositor on a device (the monitor, export,
 * the render cache), so each compiles once a session; effects can also be compiled ahead, in
 * the background (warmEffectPipelines), so adding one doesn't wait for its shaders.
 */
interface Pipelines {
  module: GPUShaderModule
  composite: Map<string, GPURenderPipeline>
  effects: Map<string, GPURenderPipeline>
  layout: GPUPipelineLayout
}

const pipelinesByDevice = new WeakMap<GPUDevice, Pipelines>()

function pipelinesFor(device: GPUDevice): Pipelines {
  let shared = pipelinesByDevice.get(device)
  if (!shared) {
    shared = {
      module: device.createShaderModule({ label: 'composite.wgsl', code: shaderSource }),
      composite: new Map(),
      effects: new Map(),
      // One explicit layout for every effect, so bindings an effect doesn't use are still valid.
      layout: device.createPipelineLayout({
        bindGroupLayouts: [
          device.createBindGroupLayout({
            entries: [
              { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
              { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
              { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
              { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
              { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
              { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
              { binding: 9, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 10, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 11, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 12, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 13, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } }
            ]
          })
        ]
      })
    }
    pipelinesByDevice.set(device, shared)
  }
  return shared
}

function effectPipelineDescriptor(device: GPUDevice, manifest: EffectManifest, stage: 'effect' | number): GPURenderPipelineDescriptor {
  const module = device.createShaderModule({ label: `effect ${manifest.id} ${stage}`, code: stage === 'effect' ? effectShaderSource(manifest) : prepassShaderSource(manifest, stage) })
  return {
    label: `effect ${manifest.id}`,
    layout: pipelinesFor(device).layout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: stage === 'effect' ? 'fsEffect' : 'fsPrepass', targets: [{ format: 'rgba16float' }] },
    primitive: { topology: 'triangle-list' }
  }
}

/**
 * Compiles every effect's pipelines in the background, all at once (the GPU process compiles
 * them on several cores), so the first use of an effect doesn't wait. Returns how many it compiled.
 */
export async function warmEffectPipelines(device: GPUDevice, manifests: readonly EffectManifest[]): Promise<number> {
  const shared = pipelinesFor(device)
  const jobs: Array<Promise<void>> = []
  for (const manifest of manifests) {
    // Posterize Time is worked out by the render plan: it has no GPU pass.
    if (manifest.holdsTime) continue
    for (const stage of ['effect' as const, ...(manifest.passes ?? []).map((_, i) => i)]) {
      const key = `${manifest.id}:${stage}`
      if (shared.effects.has(key)) continue
      jobs.push(
        device.createRenderPipelineAsync(effectPipelineDescriptor(device, manifest, stage)).then(
          (pipeline) => {
            if (!shared.effects.has(key)) shared.effects.set(key, pipeline)
          },
          (error: Error) => console.warn(`Couldn't compile ${key} ahead: ${error.message}`)
        )
      )
    }
  }
  await Promise.all(jobs)
  return jobs.length
}

/** `m` after `n`. */
function compose(m: Affine, n: Affine): Affine {
  return { a: m.a * n.a + m.c * n.b, b: m.b * n.a + m.d * n.b, c: m.a * n.c + m.c * n.d, d: m.b * n.c + m.d * n.d, e: m.a * n.e + m.c * n.f + m.e, f: m.b * n.e + m.d * n.f + m.f }
}

/** `m` applied to pixels of an image processed at `scale` (pixel ÷ scale first). */
function scaledAffine(m: Affine, scale: number): Affine {
  return { a: m.a / scale, b: m.b / scale, c: m.c / scale, d: m.d / scale, e: m.e, f: m.f }
}

/**
 * The GPU compositor: layers are drawn bottom to top into a 16-bit float image the
 * size of the sequence (times the playback resolution), then copied to the screen.
 * Preview and export share it.
 */
export class Compositor {
  private readonly module: GPUShaderModule
  private readonly sampler: GPUSampler
  private readonly pipelines: Map<string, GPURenderPipeline>
  private scratch = new Map<string, GPUTexture[]>()
  private uniformUsed = 0
  private preview: GPUTexture | null = null
  private targets: [GPUTexture, GPUTexture] | null = null
  private uniformPool: GPUBuffer[] = []
  private storagePool: GPUBuffer[] = []
  private storageUsed = 0
  private readonly noMask: GPUBuffer
  private readonly noPrevious: GPUTexture
  /** This render's motion source pictures (M14), by the key of the effect that reads them. */
  private motionLayers = new Map<string, CompositeLayer[]>()
  private readonly noLut: GPUTexture
  /** The frame's AI matte picture (M17): the composite's size, one matte per channel. */
  private mattes: GPUTexture | null = null
  /** This render's matte picture (a blank one when no mask reads a matte). */
  private matteView: GPUTexture
  width = 0
  height = 0

  constructor(private readonly device: GPUDevice) {
    // Shaders and pipelines are the device's, shared with every other compositor on it.
    const shared = pipelinesFor(device)
    this.module = shared.module
    this.pipelines = shared.composite
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
    this.noLut = device.createTexture({ size: [1, 1, 1], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING })
    this.noMask = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE })
    this.noPrevious = device.createTexture({ size: [1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING })
    this.matteView = this.noPrevious
  }

  /** Sets the size of the composite in pixels (sequence size × playback resolution). */
  resize(width: number, height: number): void {
    if (this.targets && width === this.width && height === this.height) return
    this.targets?.forEach((t) => t.destroy())
    this.mattes?.destroy()
    this.mattes = null
    this.width = width
    this.height = height
    const make = () =>
      this.device.createTexture({
        size: [width, height],
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC
      })
    this.targets = [make(), make()]
  }

  private pipeline(entryPoint: string): GPURenderPipeline {
    let pipeline = this.pipelines.get(entryPoint)
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `composite ${entryPoint}`,
        layout: 'auto',
        vertex: { module: this.module, entryPoint: 'vs' },
        fragment: { module: this.module, entryPoint, targets: [{ format: 'rgba16float' }] },
        primitive: { topology: 'triangle-list' }
      })
      this.pipelines.set(entryPoint, pipeline)
    }
    return pipeline
  }

  /** An effect's main pass, or (with a number) one of its earlier passes (compiled once a session, shared). */
  private effectPipeline(manifest: EffectManifest, stage: 'effect' | number = 'effect'): GPURenderPipeline {
    const shared = pipelinesFor(this.device)
    const key = `${manifest.id}:${stage}`
    let pipeline = shared.effects.get(key)
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline(effectPipelineDescriptor(this.device, manifest, stage))
      shared.effects.set(key, pipeline)
    }
    return pipeline
  }

  private presentPipeline(format: GPUTextureFormat, entryPoint: 'fsPresent' | 'fsCopy' = 'fsPresent'): GPURenderPipeline {
    const key = `present:${format}:${entryPoint}`
    let pipeline = this.pipelines.get(key)
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `${entryPoint} ${format}`,
        layout: 'auto',
        vertex: { module: this.module, entryPoint: 'vs' },
        fragment: { module: this.module, entryPoint, targets: [{ format }] },
        primitive: { topology: 'triangle-list' }
      })
      this.pipelines.set(key, pipeline)
    }
    return pipeline
  }

  /** Copies a composite into another texture as it is (e.g. 8-bit, for a preview file). */
  copy(result: GPUTexture, target: GPUTexture): void {
    const pipeline = this.presentPipeline(target.format, 'fsCopy')
    const bindGroup = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 5, resource: result.createView() },
        { binding: 6, resource: this.sampler }
      ]
    })
    const encoder = this.device.createCommandEncoder({ label: 'copy' })
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
    this.device.queue.submit([encoder.finish()])
  }

  /** A cached preview's picture as a composite-like texture (for presenting, and test probes). */
  previewTexture(bitmap: ImageBitmap): GPUTexture {
    if (!this.preview || this.preview.width !== bitmap.width || this.preview.height !== bitmap.height) {
      this.preview?.destroy()
      this.preview = this.device.createTexture({
        size: [bitmap.width, bitmap.height],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
      })
    }
    this.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: this.preview }, [bitmap.width, bitmap.height])
    return this.preview
  }

  /** A uniform buffer for one pass. Each pass in a frame needs its own (writes land before the frame runs). */
  private uniform(data: Float32Array): GPUBuffer {
    if (this.uniformUsed >= this.uniformPool.length) {
      this.uniformPool.push(this.device.createBuffer({ size: UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }))
    }
    const buffer = this.uniformPool[this.uniformUsed++]!
    this.device.queue.writeBuffer(buffer, 0, data)
    return buffer
  }

  /** A mask's data for one pass (pooled like uniforms; grown when a mask needs more). */
  private maskBuffer(mask: GpuMask | null): GPUBuffer {
    return !mask || mask.parts === 0 ? this.noMask : this.storageBuffer(mask.data)
  }

  /** Read-only data for one pass (masks, an effect's tables), pooled like uniforms and grown when needed. */
  private storageBuffer(data: Float32Array | null): GPUBuffer {
    if (!data || data.length === 0) return this.noMask
    const bytes = Math.max(256, 2 ** Math.ceil(Math.log2(data.byteLength)))
    let buffer = this.storagePool[this.storageUsed]
    if (!buffer || buffer.size < data.byteLength) {
      buffer?.destroy()
      buffer = this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
      this.storagePool[this.storageUsed] = buffer
    }
    this.storageUsed++
    this.device.queue.writeBuffer(buffer, 0, data)
    return buffer
  }

  /** A scratch texture from the pool (kept between frames). */
  private take(width: number, height: number): GPUTexture {
    const key = `${width}x${height}`
    const free = this.scratch.get(key)
    const texture = free?.pop()
    if (texture) return texture
    return this.device.createTexture({
      size: [width, height],
      format: 'rgba16float',
      // COPY_DST: a stateful effect's kept output is copied in instead of running it again.
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST
    })
  }

  private release(texture: GPUTexture): void {
    const key = `${texture.width}x${texture.height}`
    const free = this.scratch.get(key) ?? []
    free.push(texture)
    this.scratch.set(key, free)
  }

  private layerUniform(layer: CompositeLayer, scale: number): Float32Array {
    const data = new Float32Array(LAYER_BYTES / 4)
    const m = layer.inverse
    const conversion = layer.colour.conversion
    const lut = conversion.kind === 'lut' ? conversion.lut : null
    const gamut = conversion.kind === 'apple-log' ? conversion.gamut : ([1, 0, 0, 0, 1, 0, 0, 0, 1] as Matrix3)
    data.set([
      m.a, m.b, m.c, m.d, m.e, m.f, layer.width, layer.height,
      scale, layer.opacity, layer.rotation, BLEND_MODES.findIndex((b) => b.id === layer.blend),
      layer.colour.undoMacDisplay ? 1 : 0, conversion.kind === 'apple-log' ? 1 : conversion.kind === 'lut' ? 2 : conversion.kind === 'hdr' ? (conversion.transfer === 'hlg' ? 3 : 4) : 0, lut?.size ?? 1, 0,
      ...(lut?.min ?? [0, 0, 0]), 0,
      ...(lut?.max ?? [1, 1, 1]), 0,
      // WGSL matrices are column-major: column j holds row-major entries j, j+3, j+6.
      gamut[0], gamut[3], gamut[6], 0,
      gamut[1], gamut[4], gamut[7], 0,
      gamut[2], gamut[5], gamut[8], 0
    ])
    if (layer.mask) {
      // Output pixel → frame pixel, or, following the clip, → source pixel → its place by default Motion.
      const toFrame: Affine = { a: 1 / scale, b: 0, c: 0, d: 1 / scale, e: 0, f: 0 }
      const toMask = layer.mask.onClip ? compose(layer.mask.onClip, compose(layer.inverse, toFrame)) : toFrame
      this.setMask(data, layer.mask, toMask)
    }
    return data
  }

  /** The mask fields of a Layer uniform (maskTo0, maskTo1, mask). */
  private setMask(data: Float32Array, mask: GpuMask, toMask: Affine): void {
    data.set([toMask.a, toMask.b, toMask.c, toMask.d, toMask.e, toMask.f, mask.frame.width, mask.frame.height, mask.parts, maskAa(toMask), mask.invert ? 1 : 0, 0], 36)
  }

  /** One full-screen pass of a composite.wgsl entry point into `target`. */
  private draw(encoder: GPUCommandEncoder, entryPoint: string, target: GPUTexture, resources: Partial<Record<number, GPUBindingResource>>): void {
    const pipeline = this.pipeline(entryPoint)
    const used: Record<string, number[]> = {
      fsVideo: [0, 1, 2, 3, 7, 8, 9],
      fsImage: [1, 2, 3, 4, 7, 8, 9],
      fsSourceVideo: [0, 1, 2, 7],
      fsSourceImage: [1, 2, 4, 7],
      fsAdjust: [1, 2, 3, 4, 8, 9],
      fsMatteVideo: [0, 1, 2, 7],
      fsMatteImage: [1, 2, 4, 7],
      fsMatteGrow: [2, 4],
      fsMatteBlur: [1, 2, 4]
    }
    // Masks read this render's matte picture (M17).
    const entries = used[entryPoint]!.map((binding) => ({ binding, resource: resources[binding] ?? (binding === 9 ? this.matteView.createView() : binding === 1 ? this.sampler : resources[binding]!) }))
    const bindGroup = this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }

  /**
   * Runs effects on `input` (width × height), returning the result (`input` itself if there
   * are none). `toFrame` maps the input's pixels onto the frame, where masks are drawn.
   */
  private runEffects(encoder: GPUCommandEncoder, input: GPUTexture, effects: GpuEffect[], pixelScale: number, toFrame: Affine): GPUTexture {
    let current = input
    for (const effect of effects) {
      const kept = effect.state?.kept(input.width, input.height) ?? null
      if (kept) {
        const output = this.take(input.width, input.height)
        encoder.copyTextureToTexture({ texture: kept }, { texture: output }, [input.width, input.height])
        if (current !== input) this.release(current)
        current = output
        continue
      }
      const mask = effect.mask ? { parts: effect.mask.parts, invert: effect.mask.invert, toFrame: effect.mask.onClip ? scaledAffine(effect.mask.onClip, pixelScale) : toFrame, frame: effect.mask.frame } : null
      const previous = effect.state?.previous(input.width, input.height) ?? null
      // Motion transfer (M14): the source track's picture, in this input's pixels.
      const motion = effect.motionKey !== undefined ? this.motionPicture(encoder, effect.motionKey, input.width, input.height, toFrame) : null
      const temporal = effect.state || motion ? { hasPrevious: previous !== null, frames: effect.state?.frames ?? 0, sinceCut: effect.sinceCut ?? effect.state?.frames ?? 0, motionSource: motion !== null } : null
      // What the frame before's passes kept (M14), and what this frame's keep.
      const keptBefore = [0, 1].map((slot) => effect.state?.previousKept(slot as 0 | 1) ?? this.noPrevious)
      const keeping: Array<GPUTexture | null> = []
      let first: GPUTexture | null = null
      const output = this.take(input.width, input.height)
      const pipeline = this.effectPipeline(effect.manifest)
      // Earlier passes (M10) each render their own image (e.g. Mosaic's cells), reading the
      // one before; the main pass reads the last. Sizes go in the frame uniform.
      const paramsUniform = this.uniform(packParams(effect.manifest, effect.params, pixelScale))
      const data = this.storageBuffer(packData(effect.manifest, effect.params))
      const inputSize = { width: input.width, height: input.height }
      let prepass: GPUTexture | null = null
      for (const [index, pass] of (effect.manifest.passes ?? []).entries()) {
        const limit = this.device.limits.maxTextureDimension2D
        const size = pass.size(inputSize, effect.params)
        const target = this.take(Math.max(1, Math.min(limit, Math.round(size.width))), Math.max(1, Math.min(limit, Math.round(size.height))))
        const sizes = { output: { width: target.width, height: target.height }, prepass: prepass ? { width: prepass.width, height: prepass.height } : null }
        const passPipeline = this.effectPipeline(effect.manifest, index)
        const passGroup = this.device.createBindGroup({
          layout: passPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: current.createView() },
            { binding: 1, resource: this.sampler },
            { binding: 2, resource: { buffer: this.uniform(packFrame(input.width, input.height, effect.mix, effect.blend, pixelScale, null, temporal, sizes, effect.clock)) } },
            { binding: 3, resource: { buffer: paramsUniform } },
            { binding: 4, resource: { buffer: this.noMask } },
            { binding: 5, resource: (previous ?? this.noPrevious).createView() },
            { binding: 6, resource: { buffer: data } },
            { binding: 7, resource: (prepass ?? this.noPrevious).createView() },
            { binding: 8, resource: (effect.lut?.texture ?? this.noLut).createView({ dimension: '3d' }) },
            { binding: 9, resource: keptBefore[0]!.createView() },
            { binding: 10, resource: keptBefore[1]!.createView() },
            { binding: 11, resource: (first ?? this.noPrevious).createView() },
            { binding: 12, resource: (motion ?? this.noPrevious).createView() },
            { binding: 13, resource: this.matteView.createView() }
          ]
        })
        const run = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] })
        run.setPipeline(passPipeline)
        run.setBindGroup(0, passGroup)
        run.draw(3)
        run.end()
        // The first pass's image stays readable by every later pass; kept images stay until the commit.
        if (prepass && prepass !== first && !keeping.includes(prepass)) this.release(prepass)
        if (index === 0) first = target
        if (pass.keep !== undefined) keeping[pass.keep] = target
        prepass = target
      }
      const frameUniform = this.uniform(packFrame(input.width, input.height, effect.mix, effect.blend, pixelScale, mask, temporal, { output: inputSize, prepass: prepass ? { width: prepass.width, height: prepass.height } : null }, effect.clock))
      const bindGroup = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: current.createView() },
          { binding: 1, resource: this.sampler },
          { binding: 2, resource: { buffer: frameUniform } },
          { binding: 3, resource: { buffer: paramsUniform } },
          { binding: 4, resource: { buffer: this.maskBuffer(effect.mask) } },
          { binding: 5, resource: (previous ?? this.noPrevious).createView() },
          { binding: 6, resource: { buffer: data } },
          { binding: 7, resource: (prepass ?? this.noPrevious).createView() },
          { binding: 8, resource: (effect.lut?.texture ?? this.noLut).createView({ dimension: '3d' }) },
          { binding: 9, resource: keptBefore[0]!.createView() },
          { binding: 10, resource: keptBefore[1]!.createView() },
          { binding: 11, resource: (first ?? this.noPrevious).createView() },
          { binding: 12, resource: (motion ?? this.noPrevious).createView() },
          { binding: 13, resource: this.matteView.createView() }
        ]
      })
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: output.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindGroup)
      pass.draw(3)
      pass.end()
      effect.state?.commit(encoder, output, [keeping[0] ?? null, keeping[1] ?? null])
      for (const t of new Set([prepass, first, ...keeping, motion])) if (t) this.release(t)
      if (current !== input) this.release(current)
      current = output
    }
    return current
  }

  /**
   * A motion source's picture (M14): its layers drawn in order over black, as shot, into an
   * image `width` × `height` whose pixels `toFrame` maps onto the frame (the reading effect's
   * own input), so the motion is measured where the source shows on screen.
   */
  private motionPicture(encoder: GPUCommandEncoder, key: string, width: number, height: number, toFrame: Affine): GPUTexture {
    let read = this.take(width, height)
    let write = this.take(width, height)
    encoder.beginRenderPass({ colorAttachments: [{ view: read.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] }).end()
    const lutView = (colour: LayerColour) => (colour.conversion.kind === 'lut' ? colour.conversion.lut.texture : this.noLut).createView({ dimension: '3d' })
    for (const layer of this.motionLayers.get(key) ?? []) {
      // Input pixel → frame pixel → the source's pixel, at scale 1.
      const placed: CompositeLayer = { ...layer, inverse: compose(layer.inverse, toFrame), mask: null }
      const resources: Partial<Record<number, GPUBindingResource>> = { 1: this.sampler, 2: { buffer: this.uniform(this.layerUniform(placed, 1)) }, 3: read.createView(), 7: lutView(layer.colour), 8: { buffer: this.maskBuffer(null) } }
      if (layer.source.kind === 'video') resources[0] = this.device.importExternalTexture({ source: layer.source.frame })
      else resources[4] = layer.source.texture.createView()
      this.draw(encoder, layer.source.kind === 'video' ? 'fsVideo' : 'fsImage', write, resources)
      ;[read, write] = [write, read]
    }
    this.release(write)
    return read
  }

  /** A pipeline writing only one channel (0–3) of its target: a matte into the frame's matte picture. */
  private channelPipeline(channel: number): GPURenderPipeline {
    const key = `fsMatteCopy:${channel}`
    let pipeline = this.pipelines.get(key)
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: key,
        layout: 'auto',
        vertex: { module: this.module, entryPoint: 'vs' },
        fragment: { module: this.module, entryPoint: 'fsMatteCopy', targets: [{ format: 'rgba16float', writeMask: [GPUColorWrite.RED, GPUColorWrite.GREEN, GPUColorWrite.BLUE, GPUColorWrite.ALPHA][channel]! }] },
        primitive: { topology: 'triangle-list' }
      })
      this.pipelines.set(key, pipeline)
    }
    return pipeline
  }

  /**
   * The frame's AI matte picture (M17): each matte's frame drawn where its clip is, grown or
   * shrunk (Expansion) and softened (Feather), into its channel. Blank when there are none.
   */
  private mattePicture(encoder: GPUCommandEncoder, steps: MatteStep[], scale: number): GPUTexture {
    if (steps.length === 0) return this.noPrevious
    if (!this.mattes) {
      this.mattes = this.device.createTexture({ size: [this.width, this.height], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC })
    }
    const mattes = this.mattes
    encoder.beginRenderPass({ colorAttachments: [{ view: mattes.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] }).end()
    const lutView = (colour: LayerColour) => (colour.conversion.kind === 'lut' ? colour.conversion.lut.texture : this.noLut).createView({ dimension: '3d' })
    // One direction of Expansion or Feather (`reach` in composite pixels).
    const pass = (entry: 'fsMatteGrow' | 'fsMatteBlur', from: GPUTexture, reach: number, down: boolean, grow: boolean): GPUTexture => {
      const to = this.take(this.width, this.height)
      const uniform = new Float32Array(LAYER_BYTES / 4)
      uniform.set([reach, down ? 1 : 0, grow ? 1 : -1, 0], 8)
      this.draw(encoder, entry, to, { 1: this.sampler, 2: { buffer: this.uniform(uniform) }, 4: from.createView() })
      this.release(from)
      return to
    }
    for (const step of steps) {
      if (step.channel < 0 || step.channel > 3) continue
      let picture = this.take(this.width, this.height)
      const resources: Partial<Record<number, GPUBindingResource>> = { 1: this.sampler, 2: { buffer: this.uniform(this.layerUniform({ ...step.layer, mask: null }, scale)) }, 7: lutView(step.layer.colour) }
      if (step.layer.source.kind === 'video') resources[0] = this.device.importExternalTexture({ source: step.layer.source.frame })
      else resources[4] = step.layer.source.texture.createView()
      this.draw(encoder, step.layer.source.kind === 'video' ? 'fsMatteVideo' : 'fsMatteImage', picture, resources)
      const grow = Math.round(Math.abs(step.expansion) * scale)
      if (grow >= 1) {
        picture = pass('fsMatteGrow', picture, grow, false, step.expansion > 0)
        picture = pass('fsMatteGrow', picture, grow, true, step.expansion > 0)
      }
      const feather = step.feather * scale
      if (feather > 0.5) {
        picture = pass('fsMatteBlur', picture, feather, false, true)
        picture = pass('fsMatteBlur', picture, feather, true, true)
      }
      const pipeline = this.channelPipeline(step.channel)
      const into = encoder.beginRenderPass({ colorAttachments: [{ view: mattes.createView(), loadOp: 'load', storeOp: 'store' }] })
      into.setPipeline(pipeline)
      into.setBindGroup(0, this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 4, resource: picture.createView() }] }))
      into.draw(3)
      into.end()
      this.release(picture)
    }
    return mattes
  }

  /**
   * Composites `steps` (bottom first) over black. `scale` is output pixels per sequence
   * pixel. Must run in the task that produced the VideoFrames (external textures expire).
   * Returns the texture holding the result.
   */
  render(steps: CompositeStep[], scale: number): GPUTexture {
    if (!this.targets) throw new Error('Compositor has no size yet')
    this.uniformUsed = 0
    this.storageUsed = 0
    this.motionLayers = new Map()
    const encoder = this.device.createCommandEncoder({ label: 'composite' })
    let [read, write] = this.targets
    // Start from black.
    encoder.beginRenderPass({ colorAttachments: [{ view: read.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] }).end()
    const lutView = (colour: LayerColour) => (colour.conversion.kind === 'lut' ? colour.conversion.lut.texture : this.noLut).createView({ dimension: '3d' })
    const limit = this.device.limits.maxTextureDimension2D
    // AI mattes (M17) first: every mask this frame may read them.
    this.matteView = this.mattePicture(encoder, steps.filter(isMatte), scale)
    for (const step of steps) {
      if (isMatte(step)) continue
      if (isMotion(step)) {
        this.motionLayers.set(step.key, [...(this.motionLayers.get(step.key) ?? []), step.layer])
        continue
      }
      if (isAdjustment(step)) {
        if (step.effects.length === 0) continue
        // The composite is the frame times `scale`.
        const toFrame: Affine = { a: 1 / scale, b: 0, c: 0, d: 1 / scale, e: 0, f: 0 }
        const effected = this.runEffects(encoder, read, step.effects, scale, toFrame)
        const uniform = new Float32Array(LAYER_BYTES / 4)
        uniform[9] = step.opacity
        uniform[11] = BLEND_MODES.findIndex((b) => b.id === step.blend)
        if (step.mask) this.setMask(uniform, step.mask, toFrame)
        this.draw(encoder, 'fsAdjust', write, { 2: { buffer: this.uniform(uniform) }, 3: read.createView(), 4: effected.createView(), 8: { buffer: this.maskBuffer(step.mask) } })
        if (effected !== read) this.release(effected)
        ;[read, write] = [write, read]
        continue
      }
      let layer = step
      let processed: GPUTexture | null = null
      if (step.effects && step.effects.length > 0) {
        // The clip at its own size (times the playback resolution), then its effects.
        const s = Math.min(scale * Math.min(1, step.shownScale ?? 1), limit / step.width, limit / step.height)
        const source = this.take(Math.max(1, Math.round(step.width * s)), Math.max(1, Math.round(step.height * s)))
        const sourceUniform = this.uniform(this.layerUniform(step, scale))
        const resources: Partial<Record<number, GPUBindingResource>> = { 1: this.sampler, 2: { buffer: sourceUniform }, 7: lutView(step.colour) }
        if (step.source.kind === 'video') resources[0] = this.device.importExternalTexture({ source: step.source.frame })
        else resources[4] = step.source.texture.createView()
        this.draw(encoder, step.source.kind === 'video' ? 'fsSourceVideo' : 'fsSourceImage', source, resources)
        // Processed pixel → source pixel (÷ s) → frame pixel (the layer's Motion).
        const motion = invertAffine(step.inverse) ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
        const toFrame: Affine = { a: motion.a / s, b: motion.b / s, c: motion.c / s, d: motion.d / s, e: motion.e, f: motion.f }
        processed = this.runEffects(encoder, source, step.effects, s, toFrame)
        if (processed !== source) this.release(source)
        // Already decoded, converted and turned upright.
        layer = { ...step, source: { kind: 'image', texture: processed }, rotation: 0, colour: NO_COLOUR }
      }
      const resources: Partial<Record<number, GPUBindingResource>> = { 1: this.sampler, 2: { buffer: this.uniform(this.layerUniform(layer, scale)) }, 3: read.createView(), 7: lutView(layer.colour), 8: { buffer: this.maskBuffer(layer.mask ?? null) } }
      if (layer.source.kind === 'video') resources[0] = this.device.importExternalTexture({ source: layer.source.frame })
      else resources[4] = layer.source.texture.createView()
      this.draw(encoder, layer.source.kind === 'video' ? 'fsVideo' : 'fsImage', write, resources)
      if (processed) this.release(processed)
      ;[read, write] = [write, read]
    }
    this.device.queue.submit([encoder.finish()])
    return read
  }

  /** Copies a composite to a canvas (scaled to fit its size). */
  present(result: GPUTexture, context: GPUCanvasContext, format: GPUTextureFormat): void {
    const pipeline = this.presentPipeline(format)
    const bindGroup = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 5, resource: result.createView() },
        { binding: 6, resource: this.sampler }
      ]
    })
    const encoder = this.device.createCommandEncoder({ label: 'present' })
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
    this.device.queue.submit([encoder.finish()])
  }

  /** Uploads a 3D LUT (size³ RGB triplets, red fastest) as a 16-bit float 3D texture. */
  lutTexture(size: number, rgb: Float32Array, min: [number, number, number], max: [number, number, number]): GpuLut {
    const data = new Uint16Array(size * size * size * 4)
    for (let i = 0; i < size * size * size; i++) {
      data[i * 4] = toHalf(rgb[i * 3]!)
      data[i * 4 + 1] = toHalf(rgb[i * 3 + 1]!)
      data[i * 4 + 2] = toHalf(rgb[i * 3 + 2]!)
      data[i * 4 + 3] = toHalf(1)
    }
    const texture = this.device.createTexture({ size: [size, size, size], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
    this.device.queue.writeTexture({ texture }, data, { bytesPerRow: size * 8, rowsPerImage: size }, [size, size, size])
    return { texture, size, min, max }
  }

  /** Uploads a still image as a texture. */
  imageTexture(bitmap: ImageBitmap): GPUTexture {
    const texture = this.device.createTexture({
      size: [bitmap.width, bitmap.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    })
    this.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [bitmap.width, bitmap.height])
    return texture
  }

  destroy(): void {
    this.targets?.forEach((t) => t.destroy())
    this.uniformPool.forEach((b) => b.destroy())
    this.storagePool.forEach((b) => b.destroy())
    this.noMask.destroy()
    this.noPrevious.destroy()
    this.preview?.destroy()
    for (const list of this.scratch.values()) list.forEach((t) => t.destroy())
    this.scratch.clear()
    this.noLut.destroy()
  }
}
