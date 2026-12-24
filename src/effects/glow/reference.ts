import { fromOklab, toDisplay, toLinear } from '../../engine/effects/colour-spaces'
import { clamp, loader, num, smoothstep, type Params, type RefImage, type Reference } from '../shared/reference'
import { glowReduce, glowSigma } from './size'

export function glowReference(image: RefImage, p: Params): Reference {
  const { width: W, height: H } = image
  const load = loader(image)
  const f = glowReduce(image, p)
  if (!f) return load
  const w = Math.ceil(W / f)
  const h = Math.ceil(H / f)
  const t = num(p, 'threshold') / 100
  const bright = new Float64Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let j = 0; j < f; j++)
        for (let i = 0; i < f; i++) {
          const c = load(x * f + i, y * f + j)
          const k = (smoothstep(t - 0.1, t + 0.1, Math.max(c[0], c[1], c[2])) * c[3]) / (f * f)
          toLinear(c.slice(0, 3)).forEach((v, n) => (bright[(y * w + x) * 3 + n]! += v * k))
        }
  const blurred = (tight: boolean) => {
    const s = glowSigma(image, p) / f / (tight ? 5 : 1)
    const sigma = f === 1 ? Math.max(s, 0.05) : Math.sqrt(Math.max(s * s - 0.25, 0.01))
    const reach = Math.ceil(sigma * 3)
    const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)))
    const total = weights.reduce((a, b) => a + b, 0)
    const along = (from: Float64Array, dx: number, dy: number) => {
      const out = new Float64Array(from.length)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let i = -reach; i <= reach; i++) {
            const o = (clamp(y + i * dy, 0, h - 1) * w + clamp(x + i * dx, 0, w - 1)) * 3
            for (let n = 0; n < 3; n++) out[(y * w + x) * 3 + n]! += (from[o + n]! * weights[i + reach]!) / total
          }
      return out
    }
    return along(along(bright, 1, 0), 0, 1)
  }
  const [wide, tight] = [blurred(false), blurred(true)]
  const angle = (num(p, 'hue') * Math.PI) / 180
  const tint = fromOklab([0.75, 0.17 * Math.cos(angle), 0.17 * Math.sin(angle)]).map((v) => Math.max(v, 0))
  const luma = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  const k = clamp(num(p, 'tint') / 100, 0, 1)
  return (x, y) => {
    const gx = (x + 0.5) / f - 0.5
    const gy = (y + 0.5) / f - 0.5
    const [x0, y0] = [Math.floor(gx), Math.floor(gy)]
    const at = (from: Float64Array, n: number) => {
      const v = (i: number, j: number) => from[(clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1)) * 3 + n]!
      const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * (gx - x0)
      const bottom = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * (gx - x0)
      return top + (bottom - top) * (gy - y0)
    }
    const glow = [0, 1, 2].map((n) => at(wide, n) + at(tight, n) * 0.5)
    const c = load(x, y)
    const l = luma(glow) / luma(tint)
    const out = toLinear(c.slice(0, 3)).map((v, n) => v + ((glow[n]! + (tint[n]! * l - glow[n]!) * k) * num(p, 'amount')) / 100)
    return [...toDisplay(out), c[3]] as [number, number, number, number]
  }
}
