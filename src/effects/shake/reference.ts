import type { EffectClock } from '../../engine/effects/types'
import { clamp, hash4, loader, mirrored, num, straight, uniform01, type Params, type RefImage, type Reference, type Rgba } from '../shared/reference'

export function shakeReference(image: RefImage, p: Params, clock: EffectClock): Reference {
  const { width: W, height: H } = image
  if (num(p, 'amount') <= 0 && num(p, 'rotation') <= 0 && num(p, 'zoom') <= 0) return loader(image)
  const at = mirrored(image)
  const seed = Math.floor(num(p, 'seed') + 0.5)
  const random = (k: number): Rgba => [0, 1, 2, 3].map((i) => (i === 3 ? uniform01(hash4(seed, k, i, 11)) : uniform01(hash4(seed, k, i, 11)) * 2 - 1)) as Rgba
  const every = Math.max(Math.floor(num(p, 'every') + 0.5), 1)
  const pose = (t: number): Rgba => {
    const k = Math.floor(t / every)
    const into = t - k * every
    let f = clamp(into - (every - 1), 0, 1)
    if (p['style'] !== 'jerky') {
      f = into / every
      f = f * f * (3 - 2 * f)
    }
    const [a, b] = [random(k), random(k + 1)]
    return a.map((v, i) => v + (b[i]! - v) * f) as Rgba
  }
  const poses = (() => {
    const shutter = clamp(num(p, 'blur') / 100, 0, 1)
    return shutter <= 0 ? [pose(clock.frame)] : Array.from({ length: 8 }, (_, j) => pose(clock.frame - (shutter * j) / 8))
  })()
  return (x, y) => {
    const sum: Rgba = [0, 0, 0, 0]
    for (const q of poses) {
      const mx = p['direction'] === 'updown' ? 0 : (q[0] * num(p, 'amount') * H) / 100
      const my = p['direction'] === 'sideways' ? 0 : (q[1] * num(p, 'amount') * H) / 100
      const r = (q[2] * num(p, 'rotation') * Math.PI) / 180
      const z = 1 + (q[3] * num(p, 'zoom')) / 100
      const dx = (x + 0.5 - W / 2 - mx) / z
      const dy = (y + 0.5 - H / 2 - my) / z
      at(W / 2 + Math.cos(r) * dx + Math.sin(r) * dy, H / 2 - Math.sin(r) * dx + Math.cos(r) * dy).forEach((v, i) => (sum[i] = sum[i]! + v / poses.length))
    }
    return straight(sum)
  }
}
