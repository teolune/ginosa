import type { ParamValue } from '@engine/effects/types'
import { maskAlpha, newShape, packMask, resolveShape, type ResolvedShape } from '@engine/masks/masks'
import { applyAffine, inverseMotion, invertAffine, type Affine } from '@engine/timeline/motion'
import { effectById } from '../../../effects/registry'
import { getGpu } from '../gpu/shared'
import { Compositor, type CompositeLayer, type CompositeStep, type GpuEffect, type GpuMask, type MatteStep } from './compositor'

/**
 * AI mattes (M17) on the GPU against the CPU: a matte's frame drawn where its clip is into the
 * frame's matte picture (its channel), grown or shrunk (Expansion) and softened (Feather), then
 * read by masks: a clip's own mask, an effect's mask on a moved clip, combined with other shapes,
 * and an adjustment layer's at half playback resolution. Every pixel is compared.
 */

const W = 480
const H = 270
const frame = { width: W, height: H }

/** The test matte (8-bit): a soft cone round (200, 135) and a hard bar on the right. */
function matteByte(i: number, j: number): number {
  const cone = Math.max(0, 1 - Math.hypot(i + 0.5 - 200, j + 0.5 - 135) / 100)
  const bar = i >= 330 && i < 420 && j >= 60 && j < 200 ? 1 : 0
  return Math.round(255 * Math.max(cone, bar))
}
const matteAt = (i: number, j: number) => matteByte(Math.min(W - 1, Math.max(0, i)), Math.min(H - 1, Math.max(0, j))) / 255
/** What the shader makes of a matte value (the encoder's noise near black and white taken out). */
const cleaned = (v: number) => Math.min(1, Math.max(0, (v - 0.004) / 0.992))
/** The grey ramp the effects run on. */
const column = (i: number) => Math.round((255 * Math.min(W - 1, Math.max(0, i))) / (W - 1)) / 255

async function texture(compositor: Compositor, value: (i: number, j: number) => number): Promise<GPUTexture> {
  const canvas = new OffscreenCanvas(W, H)
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(W, H)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const v = value(i, j)
      image.data.set([v, v, v, 255], (j * W + i) * 4)
    }
  ctx.putImageData(image, 0, 0)
  return compositor.imageTexture(await createImageBitmap(canvas))
}

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1
  const e = (h >> 10) & 0x1f
  const m = h & 0x3ff
  if (e === 0) return s * 2 ** -14 * (m / 1024)
  if (e === 31) return m ? NaN : s * Infinity
  return s * 2 ** (e - 15) * (1 + m / 1024)
}

async function readRed(device: GPUDevice, texture: GPUTexture): Promise<Float32Array> {
  const { width, height } = texture
  const bytesPerRow = Math.ceil((width * 8) / 256) * 256
  const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const half = new Uint16Array(buffer.getMappedRange())
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = halfToFloat(half[y * (bytesPerRow / 2) + x * 4]!)
  buffer.unmap()
  buffer.destroy()
  return out
}

/** Bilinear in a w × h picture of values, at pixel coordinates (centres at +0.5), edges clamped. */
function bilinear(get: (i: number, j: number) => number, x: number, y: number): number {
  const i = Math.floor(x - 0.5)
  const j = Math.floor(y - 0.5)
  const fx = x - 0.5 - i
  const fy = y - 0.5 - j
  return (get(i, j) * (1 - fx) + get(i + 1, j) * fx) * (1 - fy) + (get(i, j + 1) * (1 - fx) + get(i + 1, j + 1) * fx) * fy
}

/** The CPU's matte picture (at frame size, matte unmoved): Expansion then Feather, as the shader does them. */
function reference(expansion: number, feather: number): Float32Array {
  let p = new Float32Array(W * H)
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) p[j * W + i] = cleaned(matteAt(i, j))
  const at = (q: Float32Array, i: number, j: number) => q[Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))]!
  const grow = Math.round(Math.abs(expansion))
  for (const down of [false, true]) {
    if (grow < 1) break
    const q = new Float32Array(W * H)
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        let v = at(p, i, j)
        for (let k = 1; k <= grow; k++) {
          const a = down ? at(p, i, j + k) : at(p, i + k, j)
          const b = down ? at(p, i, j - k) : at(p, i - k, j)
          v = expansion > 0 ? Math.max(v, a, b) : Math.min(v, a, b)
        }
        q[j * W + i] = v
      }
    p = q
  }
  for (const down of [false, true]) {
    if (feather <= 0.5) break
    const n = Math.min(96, Math.max(1, Math.ceil(feather)))
    const q = new Float32Array(W * H)
    const source = p
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        let sum = 0
        for (let k = 0; k <= n; k++) {
          const off = (k / n - 0.5) * feather
          sum += down ? bilinear((a, b) => at(source, a, b), i + 0.5, j + 0.5 + off) : bilinear((a, b) => at(source, a, b), i + 0.5 + off, j + 0.5)
        }
        q[j * W + i] = sum / (n + 1)
      }
    p = q
  }
  return p
}

const identity: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

export async function runMatteGpuTest() {
  const { device } = await getGpu()
  const compositor = new Compositor(device)
  const matteImage = await texture(compositor, matteByte)
  const white = await texture(compositor, () => 255)
  const ramp = await texture(compositor, (i) => Math.round(column(i) * 255))
  const layer = (source: GPUTexture, inverse: Affine = identity): CompositeLayer => ({ source: { kind: 'image', texture: source }, inverse, width: W, height: H, rotation: 0, opacity: 1, blend: 'normal', colour: { undoMacDisplay: false, conversion: { kind: 'none' } } })
  const matte = (channel: number, inverse: Affine = identity, expansion = 0, feather = 0): MatteStep => ({ kind: 'matte', channel, feather, expansion, layer: layer(matteImage, inverse) })
  const shape = (channel: number, changes: Partial<ResolvedShape> = {}): ResolvedShape => ({ ...resolveShape(newShape('m', 'ellipse', frame), 0), kind: 'matte', feather: 0, channel, ...changes })
  const gpuMask = (shapes: ResolvedShape[], invert = false): GpuMask => ({ ...packMask(shapes), invert, frame })
  const invertFx = (mask: GpuMask | null): GpuEffect => {
    const manifest = effectById('invert')!
    return { manifest, params: Object.fromEntries(manifest.params.map((p) => [p.id, p.default])) as Record<string, ParamValue>, mix: 1, blend: 'normal', mask }
  }
  const checks: Array<{ name: string; error: number; limit: number; pixels: number }> = []
  const compare = async (name: string, steps: CompositeStep[], scale: number, expected: (x: number, y: number) => number | null, limit = 0.004) => {
    const w = Math.round(W * scale)
    const h = Math.round(H * scale)
    compositor.resize(w, h)
    const got = await readRed(device, compositor.render(steps, scale))
    let worst = 0
    let pixels = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const want = expected(x + 0.5, y + 0.5)
        if (want === null) continue
        pixels++
        worst = Math.max(worst, Math.abs(got[y * w + x]! - want))
      }
    checks.push({ name, error: Math.round(worst * 10000) / 10000, limit, pixels })
  }
  const plain = reference(0, 0)
  const pixel = (p: Float32Array) => (x: number, y: number) => p[Math.floor(y) * W + Math.floor(x)]!
  const inverted = (v: number, a: number) => v + (1 - 2 * v) * a

  // A white clip whose own mask is the matte: what shows is the matte picture.
  const shown = (mask: GpuMask): CompositeStep => ({ ...layer(white), effects: [], mask })
  await compare('matte picture, as it is (a clip’s mask)', [matte(0), shown(gpuMask([shape(0)]))], 1, pixel(plain))

  // Channel 2 beside a moved matte on channel 0, minus an ellipse.
  const motion = { positionX: 260, positionY: 150, scale: 70, scaleWidth: 100, rotation: 20, anchorX: W / 2, anchorY: H / 2 }
  const inverse = inverseMotion(motion)!
  const ellipse: ResolvedShape = { ...resolveShape(newShape('e', 'ellipse', frame), 0), mode: 'subtract', position: [380, 130], size: [80, 120], feather: 6 }
  const channelTwo = [shape(2), ellipse]
  await compare('channel 2, minus an ellipse', [matte(0, inverse), matte(2), shown(gpuMask(channelTwo))], 1, (x, y) => maskAlpha(channelTwo, x, y, 1, frame, 1, (c, px, py) => (c === 2 ? pixel(plain)(px, py) : -1)))

  // Moved by its clip's Motion: drawn where the clip is (scaled 70%, turned 20°).
  await compare('moved with its clip’s Motion', [matte(1, inverse), shown(gpuMask([shape(1)]))], 1, (x, y) => {
    const p = applyAffine(inverse, x, y)
    if (p.x < -1.5 || p.y < -1.5 || p.x > W + 1.5 || p.y > H + 1.5) return 0
    if (p.x < 1.5 || p.y < 1.5 || p.x > W - 1.5 || p.y > H - 1.5) return null
    return cleaned(bilinear(matteAt, p.x, p.y))
  })

  // Expansion and Feather, in frame pixels.
  const grown = reference(6, 10)
  await compare('Expansion 6, Feather 10', [matte(3, identity, 6, 10), shown(gpuMask([shape(3)]))], 1, pixel(grown), 0.006)
  const shrunk = reference(-5, 0)
  await compare('Expansion −5 (shrinks it)', [matte(0, identity, -5, 0), shown(gpuMask([shape(0)]))], 1, pixel(shrunk))
  const softened = reference(0, 40)
  await compare('Feather 40', [matte(0, identity, 0, 40), shown(gpuMask([shape(0)]))], 1, pixel(softened), 0.006)

  // In an effect's mask on a moved clip: Invert runs on the clip's own pixels, the matte stays on the frame.
  const toFrame = invertAffine(inverse)!
  const processed = (i: number, j: number) => {
    const f = applyAffine(toFrame, i + 0.5, j + 0.5)
    return inverted(column(i), bilinear((a, b) => plain[Math.min(H - 1, Math.max(0, b)) * W + Math.min(W - 1, Math.max(0, a))]!, f.x, f.y))
  }
  await compare('an effect’s mask on a moved clip', [matte(0), { ...layer(ramp, inverse), effects: [invertFx(gpuMask([shape(0)]))] }], 1, (x, y) => {
    const p = applyAffine(inverse, x, y)
    if (p.x < 1.5 || p.y < 1.5 || p.x > W - 1.5 || p.y > H - 1.5) return null
    return bilinear(processed, p.x, p.y)
  }, 0.005)

  // An adjustment layer's mask at half playback resolution: the matte picture is made at that size.
  const below = (x: number) => {
    const p = x / 0.5 - 0.5
    const i = Math.floor(p)
    const t = p - i
    return column(i) * (1 - t) + column(i + 1) * t
  }
  await compare('adjustment layer at half resolution', [matte(0), { ...layer(ramp), effects: [] }, { kind: 'adjustment', effects: [invertFx(null)], opacity: 1, blend: 'normal', mask: gpuMask([shape(0)]) }], 0.5, (x, y) =>
    inverted(below(x), cleaned(bilinear(matteAt, x / 0.5, y / 0.5)))
  )

  // A frame's matte picture at 4K with Expansion 10 and Feather 20.
  compositor.resize(3840, 2160)
  const steps: CompositeStep[] = [matte(0, identity, 10, 20), shown(gpuMask([shape(0)]))]
  await device.queue.onSubmittedWorkDone()
  const started = performance.now()
  for (let i = 0; i < 10; i++) compositor.render(steps, 8)
  await device.queue.onSubmittedWorkDone()
  const msPerFrame4k = Math.round(((performance.now() - started) / 10) * 100) / 100

  for (const t of [matteImage, white, ramp]) t.destroy()
  compositor.destroy()
  const failed = checks.filter((c) => !(c.error <= c.limit))
  return { verdict: failed.length === 0 ? 'pass' : 'fail', checked: checks.length, failed, worst: Math.max(...checks.map((c) => c.error)), checks, msPerFrame4k }
}
