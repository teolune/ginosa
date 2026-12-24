import { clamp, loader, mirrored, num, straight, type Params, type RefImage, type Reference, type Rgba } from '../shared/reference'

export function rgbSplitReference(image: RefImage, p: Params): Reference {
  const { width: W, height: H } = image
  const reach = (Math.max(num(p, 'amount'), 0) / 100) * H
  if (reach < 0.01) return loader(image)
  const at = mirrored(image)
  const smear = clamp(num(p, 'smear') / 100, 0, 1)
  const sides = p['colours'] === 'red-cyan' ? [-1, 1, 1] : p['colours'] === 'green-magenta' ? [1, -1, 1] : [-1, 0, 1]
  const angle = (num(p, 'angle') * Math.PI) / 180
  return (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    const half = Math.hypot(W / 2, H / 2)
    const d = p['style'] === 'centre' ? [((px - W / 2) / half) * reach, ((py - H / 2) / half) * reach] : [Math.cos(angle) * reach, Math.sin(angle) * reach]
    const tap = (side: number): Rgba => {
      if (smear <= 0) return at(px + d[0]! * side, py + d[1]! * side)
      const sum: Rgba = [0, 0, 0, 0]
      for (let k = 0; k < 8; k++) {
        const s = side + smear * (k / 7 - 0.5) * 2
        at(px + d[0]! * s, py + d[1]! * s).forEach((v, i) => (sum[i] = sum[i]! + v / 8))
      }
      return sum
    }
    const [r, g, b] = [tap(sides[0]!), tap(sides[1]!), tap(sides[2]!)]
    return straight([r[0], g[1], b[2], Math.max(r[3], g[3], b[3])])
  }
}
