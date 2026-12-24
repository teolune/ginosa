import type { EffectClock } from '../../engine/effects/types'
import { bilinear, clamp, fract, hash4, loader, num, smoothstep, uniform01, type Params, type RefImage, type Reference } from '../shared/reference'

export function vhsReference(image: RefImage, p: Params, clock: EffectClock): Reference {
  const { width: W, height: H } = image
  const load = loader(image)
  const at = (x: number, y: number) => bilinear(load, x, y)
  const t = clock.frame
  const k = (id: string) => num(p, id) / 100
  const [wobble, tracking, bleed, soft, noise, scan, curve, fade] = ['wobble', 'tracking', 'bleed', 'soft', 'noise', 'scanlines', 'curve', 'fade'].map(k) as [number, number, number, number, number, number, number, number]
  if (Math.max(wobble, tracking, bleed, soft, noise, scan, curve, fade) <= 0) return load
  const random = (a: number, b: number, salt: number) => uniform01(hash4(a, b, t, salt))
  const lumaOf = (c: readonly number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!
  return (ix, iy) => {
    const alpha = load(ix, iy)[3]
    let u = (ix + 0.5) / W
    let v = (iy + 0.5) / H
    if (curve > 0) {
      const [qx, qy] = [u * 2 - 1, v * 2 - 1]
      const [bx, by] = [qx * (1 + curve * 0.16 * qy * qy), qy * (1 + curve * 0.16 * qx * qx)]
      if (Math.abs(bx) > 1 || Math.abs(by) > 1) return [0, 0, 0, alpha]
      u = bx / 2 + 0.5
      v = by / 2 + 0.5
    }
    const line = Math.floor(v * 480 + 0.001)
    const band = 1.13 - fract(t * 0.021) * 1.26
    const inBand = (1 - smoothstep(0, 0.05 + 0.3 * tracking, Math.abs(v - band))) * tracking
    let shift = wobble * (0.0035 * (Math.sin(line * 0.045 + t * 0.35) + Math.sin(line * 0.013 - t * 0.21)) + 0.0025 * (random(line, 0, 1) * 2 - 1))
    shift += inBand * (0.03 + 0.12 * random(Math.floor(line / 4), 0, 2))
    shift += (0.5 * tracking + 0.3 * wobble) * smoothstep(0.965, 1, v) * 0.08
    const x = (u - shift) * W
    const y = v * H
    let luma = 0
    for (let i = -2; i <= 2; i++) luma += ((3 - Math.abs(i)) / 9) * lumaOf(at(x + i * soft * 0.0016 * W, y))
    let cr = 0
    let cb = 0
    for (let i = 0; i < 9; i++) {
      const c = at(x + ((i / 8) * -0.03 + 0.005) * bleed * W, y)
      const l = lumaOf(c)
      cr += (c[0] - l) / 9
      cb += (c[2] - l) / 9
    }
    cr *= 1 - fade
    cb *= 1 - fade
    const cell = Math.floor(u * 360 + 0.001)
    luma += noise * 0.22 * (random(line, cell, 3) - 0.5)
    const start = random(line, 0, 5)
    if (random(line, 0, 4) < noise * 0.006 && u > start && u < start + 0.12) luma += (1 - luma) * 0.7
    if (random(line, Math.floor(cell / 5), 6) < inBand * 0.35) luma += (1 - luma) * 0.6
    const r = luma + cr
    const b = luma + cb
    const deep = scan * 0.7 * clamp((H / 240 - 1.5) / 1.5, 0, 1)
    let gain = (1 - deep * (0.5 - 0.5 * Math.cos(v * 240 * 2 * Math.PI))) / (1 - deep * 0.4)
    if (curve > 0) {
      const [qx, qy] = [u * 2 - 1, v * 2 - 1]
      gain *= 1 - 0.35 * curve * (qx ** 4 + qy ** 4)
    }
    return [Math.max(r * gain, 0), Math.max(((luma - 0.299 * r - 0.114 * b) / 0.587) * gain, 0), Math.max(b * gain, 0), alpha]
  }
}
