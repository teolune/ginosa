import { toDisplay, toLinear } from '../../engine/effects/colour-spaces'
import type { ParamValue } from '../../engine/effects/types'
import type { RefImage } from '../mosaic/reference'
import { blurReduce, blurSigma, blurSize } from './size'

type Rgba = [number, number, number, number]

/** The CPU version of Blur's passes, for tests: the output colour (display RGBA) of pixel (x, y). */
export function blurReference(image: RefImage, params: Record<string, ParamValue>): (x: number, y: number) => Rgba {
  const { width: W, height: H, rgba } = image
  const clampTo = (v: number, n: number) => Math.min(n - 1, Math.max(0, v))
  const load = (x: number, y: number): Rgba => {
    const i = (clampTo(y, H) * W + clampTo(x, W)) * 4
    return [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!, rgba[i + 3]!]
  }
  const f = blurReduce({ width: W, height: H }, params)
  if (!f) return load
  const { width: w, height: h } = blurSize({ width: W, height: H }, params)
  const linear = new Float64Array(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const a = rgba[i * 4 + 3]!
    toLinear([rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!]).forEach((v, k) => (linear[i * 4 + k] = v * a))
    linear[i * 4 + 3] = a
  }
  let small = new Float64Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let j = 0; j < f.y; j++)
        for (let i = 0; i < f.x; i++) {
          const o = (clampTo(y * f.y + j, H) * W + clampTo(x * f.x + i, W)) * 4
          for (let k = 0; k < 4; k++) small[(y * w + x) * 4 + k]! += linear[o + k]! / (f.x * f.y)
        }
  const sigmaOn = (factor: number) => {
    const s = blurSigma({ width: W, height: H }, params) / factor
    return factor === 1 ? s : Math.sqrt(Math.max(s * s - 0.25, 0.01))
  }
  const along = (dx: number, dy: number, sigma: number) => {
    const out = new Float64Array(small.length)
    const reach = Math.ceil(sigma * 3)
    const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)))
    const total = weights.reduce((a, b) => a + b, 0)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let i = -reach; i <= reach; i++) {
          const o = (clampTo(y + i * dy, h) * w + clampTo(x + i * dx, w)) * 4
          for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k]! += (small[o + k]! * weights[i + reach]!) / total
        }
    small = out
  }
  if (params.direction !== 'vertical') along(1, 0, sigmaOn(f.x))
  if (params.direction !== 'horizontal') along(0, 1, sigmaOn(f.y))
  return (x, y) => {
    const gx = (x + 0.5) / f.x - 0.5
    const gy = (y + 0.5) / f.y - 0.5
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const at = (i: number, j: number, k: number) => small[(clampTo(j, h) * w + clampTo(i, w)) * 4 + k]!
    const c = [0, 1, 2, 3].map((k) => {
      const top = at(x0, y0, k) * (1 - (gx - x0)) + at(x0 + 1, y0, k) * (gx - x0)
      const bottom = at(x0, y0 + 1, k) * (1 - (gx - x0)) + at(x0 + 1, y0 + 1, k) * (gx - x0)
      return top * (1 - (gy - y0)) + bottom * (gy - y0)
    }) as Rgba
    if (c[3] <= 1e-6) return [0, 0, 0, 0]
    return [...toDisplay([c[0] / c[3], c[1] / c[3], c[2] / c[3]]), c[3]] as Rgba
  }
}
