import type { EffectClock, ParamValue } from '../../engine/effects/types'

/** What the CPU references share (tests only): an image, reading it, and the random numbers of random.wgsl. */
export interface RefImage {
  width: number
  height: number
  /** Straight-alpha display RGBA, 0–1, row by row. */
  rgba: Float32Array
}
export type Rgba = [number, number, number, number]
export type Params = Record<string, ParamValue>
/** The effect's output colour (display RGBA) at the pixel whose centre is (x + 0.5, y + 0.5). */
export type Reference = (x: number, y: number) => Rgba

export const num = (p: Params, id: string): number => Number(p[id] ?? 0)
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export const fract = (v: number): number => v - Math.floor(v)

export function pcg(v: number): number {
  const state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0
  return ((word >>> 22) ^ word) >>> 0
}
export function hash4(a: number, b: number, c: number, d: number): number {
  return pcg((a + pcg((b + pcg((c + pcg(d >>> 0)) >>> 0)) >>> 0)) >>> 0)
}
export const uniform01 = (h: number): number => ((h >>> 8) + 0.5) / 16777216

/** Reads a texel, held at the edges. */
export function loader(image: RefImage): (x: number, y: number) => Rgba {
  const { width: W, height: H, rgba } = image
  return (x, y) => {
    const i = (clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)) * 4
    return [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!, rgba[i + 3]!]
  }
}

/** Bilinear at (px, py) in pixels from a texel function. */
export function bilinear(texel: (x: number, y: number) => Rgba, px: number, py: number): Rgba {
  const fx = px - 0.5
  const fy = py - 0.5
  const x = Math.floor(fx)
  const y = Math.floor(fy)
  const tx = fx - x
  const ty = fy - y
  const [a, b, c, d] = [texel(x, y), texel(x + 1, y), texel(x, y + 1), texel(x + 1, y + 1)]
  return a.map((_, k) => (a[k]! * (1 - tx) + b[k]! * tx) * (1 - ty) + (c[k]! * (1 - tx) + d[k]! * tx) * ty) as Rgba
}

/** mirror.wgsl's mirrorAt: mirrored past the edges, bilinear, premultiplied. */
export function mirrored(image: RefImage): (px: number, py: number) => Rgba {
  const load = loader(image)
  const fold = (v: number, n: number) => {
    const m = ((v % (2 * n)) + 2 * n) % (2 * n)
    return m >= n ? 2 * n - 1 - m : m
  }
  const texel = (x: number, y: number): Rgba => {
    const c = load(fold(x, image.width), fold(y, image.height))
    return [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]]
  }
  return (px, py) => bilinear(texel, px, py)
}

export const straight = (c: Rgba): Rgba => (c[3] <= 1e-5 ? [0, 0, 0, 0] : [c[0] / c[3], c[1] / c[3], c[2] / c[3], c[3]])

export const STILL_CLOCK: EffectClock = { frame: 0, beat: 0, beatsPerFrame: 0.08, beatsPerBar: 4 }
