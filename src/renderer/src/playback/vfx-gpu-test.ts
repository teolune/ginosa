import type { EffectClock, ParamValue } from '@engine/effects/types'
import { blobDraw, blobTrack, type BlobState } from '../../../effects/blob-tracking/reference'
import { echoReference, type EchoState } from '../../../effects/echo/reference'
import { glowReference } from '../../../effects/glow/reference'
import { pixelSortReference } from '../../../effects/pixel-sort/reference'
import { effectById } from '../../../effects/registry'
import { rgbSplitReference } from '../../../effects/rgb-split/reference'
import { shakeReference } from '../../../effects/shake/reference'
import type { RefImage, Reference } from '../../../effects/shared/reference'
import { strobeReference } from '../../../effects/strobe/reference'
import { vhsReference } from '../../../effects/vhs/reference'
import { getGpu } from '../gpu/shared'
import { Compositor, type CompositeStep, type GpuEffect } from './compositor'
import { TemporalStore } from './temporal'

/**
 * M19 part 2's effects (RGB Split, Shake, Strobe, Glow, Echo, VHS & CRT, Pixel Sort) on the GPU against
 * their CPU references, and Blob Tracking frame after frame, on a picture with shapes, gradients and fine detail; then each one's time at 4K.
 */
const W = 480
const H = 270

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1
  const e = (h >> 10) & 0x1f
  const m = h & 0x3ff
  return e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? (m ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + m / 1024)
}

/** A half-float picture read back, RGBA row by row. */
export async function readPicture(device: GPUDevice, texture: GPUTexture): Promise<Float32Array> {
  const row = Math.ceil((texture.width * 8) / 256) * 256
  const buffer = device.createBuffer({ size: row * texture.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, [texture.width, texture.height])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const half = new Uint16Array(buffer.getMappedRange())
  const out = new Float32Array(texture.width * texture.height * 4)
  for (let y = 0; y < texture.height; y++) for (let i = 0; i < texture.width * 4; i++) out[y * texture.width * 4 + i] = halfToFloat(half[y * (row / 2) + i]!)
  buffer.unmap()
  buffer.destroy()
  return out
}

/** The test picture, `shift` pixels along: a sky, a round light, hard blocks and stripes. */
function draw(width: number, height: number, shift: number): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(width * height * 4)
  const k = height / H
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [u, v] = [x / k - shift, y / k]
      let c = [40 + v * 0.45, 50 + v * 0.2 + u * 0.12, 130 - v * 0.25]
      const d = Math.hypot(u - 150, v - 95)
      if (d < 46) c = [250 - d, 225 - d * 1.5, 150 - d * 2]
      if (u > 260 && u < 330 && v > 60 && v < 230) c = [205, 60 + ((v * 3) % 90), 70]
      if (u > 350 && u < 440 && v > 120) c = Math.floor(u / 7) % 2 ? [235, 235, 240] : [22, 20, 30]
      if (v > 235) c = [18 + (u % 40), 90, 60 + (u % 50) * 2]
      rgba.set([...c, 255], (y * width + x) * 4)
    }
  return rgba
}

const reference = (rgba: Uint8ClampedArray): RefImage => ({ width: W, height: H, rgba: Float32Array.from(rgba, (v) => v / 255) })

export async function runVfxGpuTest() {
  const { device } = await getGpu()
  const compositor = new Compositor(device)
  compositor.resize(W, H)
  const checks: Array<{ name: string; error: number; mean: number; limit: number; off: number; where: string }> = []
  const fx = (id: string, params: Record<string, ParamValue>, clock: EffectClock): GpuEffect => {
    const manifest = effectById(id)!
    return { manifest, params: { ...Object.fromEntries(manifest.params.map((p) => [p.id, p.default])), ...params } as Record<string, ParamValue>, mix: 1, blend: 'normal', mask: null, clock }
  }
  const step = (texture: GPUTexture, width: number, height: number, effects: GpuEffect[]): CompositeStep => ({
    source: { kind: 'image', texture },
    inverse: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    width,
    height,
    rotation: 0,
    opacity: 1,
    blend: 'normal',
    colour: { undoMacDisplay: false, conversion: { kind: 'none' } },
    effects
  })
  const upload = async (rgba: Uint8ClampedArray<ArrayBuffer>, width: number, height: number) => compositor.imageTexture(await createImageBitmap(new ImageData(rgba, width, height)))
  /** `loose`: the share of pixels allowed past the limit (hard edges that land between two pixels). */
  /** `near`: a pixel may match any neighbour of the one expected (boxes may land part of a pixel apart). */
  const compare = (name: string, got: Float32Array, want: Reference, limit = 0.012, loose = 0, near = false) => {
    let [error, sum, off, n] = [0, 0, 0, 0]
    let where = ''
    for (let y = 0; y < H; y += 2)
      for (let x = y % 4 ? 1 : 0; x < W; x += 2) {
        const w = want(x, y)
        const from = (c: readonly number[]) => Math.max(...[0, 1, 2].map((k) => Math.abs(got[(y * W + x) * 4 + k]! - c[k]!)))
        let e = from(w)
        if (near && e > limit) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) e = Math.min(e, from(want(x + i, y + j)))
        sum += e
        n++
        if (!(e <= limit)) {
          off++
          if (!(e <= error)) where = `(${x}, ${y}): got ${[0, 1, 2].map((k) => got[(y * W + x) * 4 + k]!.toFixed(3))}, expected ${w.slice(0, 3).map((v) => v.toFixed(3))}`
        }
        if (!(e <= error)) error = e
      }
    const round = (v: number) => Math.round(v * 1e5) / 1e5
    checks.push({ name, error: round(off / n <= loose ? Math.min(error, limit) : error), mean: round(sum / n), limit, off: round(off / n), where })
  }

  const rgba = draw(W, H, 0)
  const image = reference(rgba)
  const texture = await upload(rgba, W, H)
  const clock = (frame: number): EffectClock => ({ frame, beat: frame * 0.08, beatsPerFrame: 0.08, beatsPerBar: 4 })
  const one = async (name: string, id: string, params: Record<string, ParamValue>, make: (image: RefImage, p: Record<string, ParamValue>, c: EffectClock) => Reference, frame = 0, limit = 0.012, loose = 0) => {
    const effect = fx(id, params, clock(frame))
    compare(name, await readPicture(device, compositor.render([step(texture, W, H, [effect])], 1)), make(image, effect.params, clock(frame)), limit, loose)
  }

  await one('RGB split 3%', 'rgb-split', { amount: 3 }, rgbSplitReference)
  await one('RGB split 5% at 63°, red | cyan', 'rgb-split', { amount: 5, angle: 63, colours: 'red-cyan' }, rgbSplitReference)
  await one('RGB split from the centre, smeared, green | magenta', 'rgb-split', { amount: 8, style: 'centre', smear: 70, colours: 'green-magenta' }, rgbSplitReference)
  await one('RGB split off', 'rgb-split', { amount: 0 }, rgbSplitReference)
  await one('shake, smooth, frame 7', 'shake', { amount: 6, rotation: 3, zoom: 15, every: 5 }, shakeReference, 7)
  await one('shake, jerky, frame 12', 'shake', { amount: 9, rotation: 5, every: 4, style: 'jerky', seed: 3 }, shakeReference, 12)
  await one('shake, sideways, no blur', 'shake', { amount: 9, rotation: 0, blur: 0, direction: 'sideways' }, shakeReference, 5)
  await one('shake off', 'shake', { amount: 0, rotation: 0 }, shakeReference, 5)
  for (const frame of [0, 1, 3, 4, 6, 7, 12, 13]) await one(`strobe on 1/8, frame ${frame}`, 'strobe', { note: '1/8' }, strobeReference, frame)
  await one('strobe, negative at 60%, every 3 frames', 'strobe', { timing: 'frames', every: 3, look: 'negative', amount: 60, hold: 30 }, strobeReference, 3)
  await one('strobe held on black', 'strobe', { timing: 'always', look: 'black', amount: 45 }, strobeReference, 9)
  await one('glow 80%', 'glow', {}, glowReference)
  await one('glow tinted, wide', 'glow', { amount: 150, threshold: 40, radius: 80, tint: 90, hue: 305 }, glowReference)
  await one('glow, tight', 'glow', { amount: 200, threshold: 70, radius: 4 }, glowReference)
  await one('glow off', 'glow', { amount: 0 }, glowReference)
  // Noise and torn lines have hard edges: a pixel in 200 may fall on the other side of one.
  await one('VHS as it comes, frame 11', 'vhs', {}, vhsReference, 11, 0.012, 0.005)
  await one('VHS worn out, frame 40', 'vhs', { wobble: 70, tracking: 80, bleed: 90, soft: 80, noise: 70, fade: 35 }, vhsReference, 40, 0.012, 0.005)
  await one('VHS as a curved television', 'vhs', { wobble: 0, tracking: 0, bleed: 15, soft: 15, noise: 0, fade: 0, scanlines: 70, curve: 60 }, vhsReference, 2, 0.012, 0.005)
  await one('VHS off', 'vhs', { wobble: 0, tracking: 0, bleed: 0, soft: 0, noise: 0, fade: 0 }, vhsReference, 2)
  // Sorting picks between near-equal pixels, so a few may differ.
  await one('pixel sort down 30%', 'pixel-sort', {}, pixelSortReference, 0, 0.02, 0.01)
  await one('pixel sort up 80%', 'pixel-sort', { streak: 80, low: 10, high: 95, direction: 'up' }, pixelSortReference, 0, 0.02, 0.01)
  await one('pixel sort right 60%, thick', 'pixel-sort', { streak: 60, direction: 'right', thickness: 16, ragged: 0 }, pixelSortReference, 0, 0.02, 0.01)
  await one('pixel sort left 12%', 'pixel-sort', { streak: 12, direction: 'left', low: 40, high: 100 }, pixelSortReference, 0, 0.02, 0.01)
  await one('pixel sort off', 'pixel-sort', { streak: 0 }, pixelSortReference)

  // Echo, frame after frame on a moving picture.
  const frames = await Promise.all(Array.from({ length: 16 }, async (_, n) => ({ image: reference(draw(W, H, n * 6)), texture: await upload(draw(W, H, n * 6), W, H) })))
  for (const [name, params] of [
    ['echo, lighten, every 4', { every: 4 }],
    ['echo, darken, on 1/16', { mode: 'darken', timing: 'beat', note: '1/16', last: 80 }],
    ['echo, blend, growing', { mode: 'blend', every: 3, drift: 6, last: 90 }]
  ] as Array<[string, Record<string, ParamValue>]>) {
    const store = new TemporalStore(device, 25)
    let state: EchoState = null
    for (let n = 0; n < frames.length; n++) {
      const effect: GpuEffect = { ...fx('echo', params, clock(n)), state: store.state('clip:echo', name, n) }
      const got = compositor.render([step(frames[n]!.texture, W, H, [effect])], 1)
      const next = echoReference(frames[n]!.image, state, n, effect.params, clock(n))
      state = next.state
      if (n === 1 || n === 7 || n === 15) compare(`${name}, frame ${n}`, await readPicture(device, got), next.at)
    }
    store.clear()
  }
  for (const f of frames) f.texture.destroy()

  // Blob Tracking, frame after frame: five things moving their own ways on a plain ground. Everything drawn
  // sits on the tracking, so a box that strays, or picks another target, shows. Lines and letters have hard
  // edges, so a match within a pixel counts, and two pixels in a thousand may miss.
  const scene = (n: number) => {
    const out = new Uint8ClampedArray(W * H * 4)
    const things = [
      { x: 60 + n * 4, y: 60 + n, r: 13, c: [240, 70, 50] },
      { x: 400 - n * 3, y: 90, r: 17, c: [250, 245, 230] },
      { x: 220 + Math.sin(n / 5) * 40, y: 190, r: 11, c: [60, 230, 120] },
      { x: 330, y: 210 - n * 2, r: 15, c: [90, 120, 250] },
      { x: 90, y: 215, r: 10, c: [235, 200, 60] }
    ]
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const hit = things.find((t) => Math.hypot(x - t.x, y - t.y) < t.r)
        out.set([...(hit?.c ?? [48 + x / 16, 46, 60]), 255], (y * W + x) * 4)
      }
    return out
  }
  const shots = await Promise.all(Array.from({ length: 24 }, async (_, n) => ({ image: reference(scene(n)), texture: await upload(scene(n), W, H) })))
  for (const [name, params] of [
    ['blobs, as they come', {}],
    ['blobs, movement, corners, chain, only the boxes', { follow: 'movement', shape: 'corners', lines: 'chain', outside: 'black', thickness: 6, text: 3 }],
    ['blobs, bright, circles, web, zoomed', { follow: 'bright', shape: 'circle', lines: 'web', inside: 'zoom', colour: 'red', thickness: 8 }],
    ['blobs, green things, negative', { follow: 'colour', hue: 145, inside: 'negative', shape: 'boxcross', size: 18, labels: 'position' }],
    ['blobs, dark on, pixelated, mono outside, letting go', { life: 6, inside: 'pixels', outside: 'mono', colour: 'negative', steady: 20 }]
  ] as Array<[string, Record<string, ParamValue>]>) {
    const store = new TemporalStore(device, 25)
    let state: BlobState | null = null
    for (let n = 0; n < shots.length; n++) {
      const effect: GpuEffect = { ...fx('blob-tracking', params, clock(n)), state: store.state('clip:blobs', name, n) }
      const got = compositor.render([step(shots[n]!.texture, W, H, [effect])], 1)
      state = blobTrack(shots[n]!.image, state, effect.params)
      if (n === 0 || n === 9 || n === 23) {
        const boxes = state.slots.filter((s) => s.strength > 0).length
        compare(`${name}, frame ${n} (${boxes} boxes)`, await readPicture(device, got), blobDraw(shots[n]!.image, state, effect.params), 0.1, 0.002, true)
      }
    }
    store.clear()
  }
  // The recipe in Outside's help: a copy of the clip on the track above with any effect, then Blob Tracking on
  // See-through. Inside the boxes the effect shows; outside, the clip beneath.
  {
    const store = new TemporalStore(device, 25)
    const params = { outside: 'clear', shape: 'none', labels: 'none', lines: 'none', size: 20 }
    let state: BlobState | null = null
    for (let n = 0; n < 12; n++) {
      const blobs: GpuEffect = { ...fx('blob-tracking', params, clock(n)), state: store.state('clip:recipe', 'recipe', n) }
      const got = compositor.render([step(shots[n]!.texture, W, H, []), step(shots[n]!.texture, W, H, [fx('invert', {}, clock(n)), blobs])], 1)
      const inverted: RefImage = { width: W, height: H, rgba: shots[n]!.image.rgba.map((v, i) => (i % 4 === 3 ? v : 1 - v)) }
      state = blobTrack(inverted, state, blobs.params)
      if (n < 11) continue
      const top = blobDraw(inverted, state, blobs.params)
      let inside = 0
      compare('any effect only inside the boxes, over the clip beneath', await readPicture(device, got), (x, y) => {
        const [c, i] = [top(x, y), (Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))) * 4]
        if (c[3] > 0.5) inside++
        return c[3] > 0.5 ? c : [shots[n]!.image.rgba[i]!, shots[n]!.image.rgba[i + 1]!, shots[n]!.image.rgba[i + 2]!, 1]
      }, 0.05, 0.002, true)
      if (inside < 200) checks.push({ name: 'the recipe had boxes to look inside', error: 1, mean: 0, limit: 0, off: 0, where: `${inside} pixels` })
    }
    store.clear()
  }
  for (const f of shots) f.texture.destroy()
  texture.destroy()

  // Speed, each alone on a 4K frame.
  compositor.resize(3840, 2160)
  const big = await upload(draw(3840, 2160, 0), 3840, 2160)
  const ms: Record<string, number> = {}
  const store = new TemporalStore(device, 25)
  for (const [name, id, params] of [
    ['no effect', null, {}],
    ['RGB split', 'rgb-split', {}],
    ['RGB split, smeared', 'rgb-split', { smear: 100 }],
    ['shake', 'shake', {}],
    ['strobe', 'strobe', {}],
    ['glow', 'glow', {}],
    ['glow, widest', 'glow', { radius: 100 }],
    ['echo', 'echo', {}],
    ['VHS', 'vhs', {}],
    ['blob tracking', 'blob-tracking', {}],
    ['blob tracking, 32 boxes in a web', 'blob-tracking', { count: 32, size: 5, lines: 'web' }],
    ['pixel sort 30%', 'pixel-sort', {}],
    ['pixel sort 100% of everything', 'pixel-sort', { streak: 100, low: 0, high: 100 }],
    ['pixel sort 4%', 'pixel-sort', { streak: 4 }]
  ] as Array<[string, string | null, Record<string, ParamValue>]>) {
    const render = (n: number) => compositor.render([step(big, 3840, 2160, id ? [{ ...fx(id, params, clock(n)), ...(id === 'echo' || id === 'blob-tracking' ? { state: store.state(`clip:${id}`, name, n) } : {}) }] : [])], 1)
    render(0)
    await device.queue.onSubmittedWorkDone()
    const start = performance.now()
    for (let i = 1; i <= 10; i++) render(i)
    await device.queue.onSubmittedWorkDone()
    ms[name] = Math.round(((performance.now() - start) / 10) * 100) / 100
  }
  store.clear()
  big.destroy()
  compositor.destroy()
  const failed = checks.filter((c) => !(c.error <= c.limit))
  return { verdict: failed.length === 0 ? 'pass' : 'fail', checked: checks.length, failed, msPer4kFrame: ms, checks }
}
