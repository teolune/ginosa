import { hash4, loader, num, uniform01, type Params, type RefImage, type Reference, type Rgba } from '../shared/reference'
import { sortLayout, sortVertical } from './size'

export function pixelSortReference(image: RefImage, p: Params): Reference {
  const load = loader(image)
  const layout = sortLayout(image, p)
  if (!layout) return load
  const { across, along, thick, factor, run } = layout
  const vertical = sortVertical(p)
  const [fullAcross, fullAlong] = vertical ? [image.width, image.height] : [image.height, image.width]
  const lumaOf = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  const picked = (l: number) => l >= num(p, 'low') / 100 && l <= num(p, 'high') / 100
  const backwards = p['direction'] === 'up' || p['direction'] === 'left'
  // Every strip, sorted: null where nothing is.
  const strips = new Map<number, Array<[number, number, number] | null>>()
  const strip = (c: number) => {
    const known = strips.get(c)
    if (known) return known
    const cells = Array.from({ length: along }, (_, s) => {
      const sum = [0, 0, 0]
      for (let i = 0; i < factor; i++) {
        const a = Math.min(s * factor + i, fullAlong - 1)
        const b = Math.min(c * thick + Math.floor(thick / 2), fullAcross - 1)
        const v: Rgba = vertical ? load(b, a) : load(a, b)
        for (let k = 0; k < 3; k++) sum[k]! += (v[k]! * v[3]) / factor
      }
      return sum as [number, number, number]
    })
    const lumas = cells.map(lumaOf)
    const chunk = Math.max(1, Math.floor(run * (1 - ((0.8 * num(p, 'ragged')) / 100) * uniform01(hash4(c, 0, 0, 21))) + 0.5))
    const offset = Math.floor(uniform01(hash4(c, 1, 0, 21)) * chunk)
    const out = cells.map((_, s): [number, number, number] | null => {
      if (!picked(lumas[s]!)) return null
      const k = Math.floor((s + offset) / chunk)
      let a = s
      while (a > Math.max(k * chunk - offset, 0) && picked(lumas[a - 1]!)) a--
      let b = s + 1
      while (b < Math.min((k + 1) * chunk - offset, along) && picked(lumas[b]!)) b++
      const rank = backwards ? b - 1 - s : s - a
      let lo = 0
      let hi = 1
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2
        let count = 0
        for (let j = a; j < b; j++) if (lumas[j]! <= mid) count++
        if (count > rank) hi = mid
        else lo = mid
      }
      const sum = [0, 0, 0]
      let weights = 0
      for (let j = a; j < b; j++) {
        const d = (lumas[j]! - hi) ** 2 + 1e-5
        const w = 1e-9 / (d * d)
        weights += w
        for (let n = 0; n < 3; n++) sum[n]! += w * cells[j]![n]!
      }
      return sum.map((v) => v / weights) as [number, number, number]
    })
    strips.set(c, out)
    return out
  }
  return (x, y) => {
    const c = load(x, y)
    const [a, s0] = vertical ? [x, y] : [y, x]
    const cells = strip(Math.floor(a / thick))
    const s = (s0 + 0.5) / factor
    if (!cells[Math.floor(s)]) return c
    const i = Math.floor(s - 0.5)
    const t = s - 0.5 - i
    const at = (n: number) => cells[Math.min(along - 1, Math.max(0, n))] ?? null
    const parts = [[at(i), 1 - t] as const, [at(i + 1), t] as const].filter((q) => q[0] && q[1] > 0)
    const total = parts.reduce((sum, q) => sum + q[1], 0)
    const out = [0, 1, 2].map((k) => parts.reduce((sum, q) => sum + q[0]![k]! * q[1], 0) / Math.max(total, 1e-4))
    return [out[0]!, out[1]!, out[2]!, c[3]]
  }
}
