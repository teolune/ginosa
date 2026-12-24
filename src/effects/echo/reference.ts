import type { EffectClock } from '../../engine/effects/types'
import { noteBeats } from '../shared/notes'
import { bilinear, clamp, loader, num, type Params, type RefImage, type Reference, type Rgba } from '../shared/reference'

/** Echo's copies between frames: premultiplied RGBA, null before the first frame. */
export type EchoState = Float32Array | null

/** One frame: the new copies, and the output. `n`: frames since the reset. */
export function echoReference(image: RefImage, state: EchoState, n: number, p: Params, clock: EffectClock): { state: Float32Array; at: Reference } {
  const { width: W, height: H } = image
  const load = loader(image)
  const stamp = (() => {
    if (n === 0) return true
    if (p['timing'] === 'beat') {
      const note = noteBeats(String(p['note']), clock)
      const at = clock.beat + clock.beatsPerFrame * 0.5
      return Math.floor(at / note + 0.001) !== Math.floor((at - clock.beatsPerFrame) / note + 0.001)
    }
    return n % Math.max(Math.floor(num(p, 'every') + 0.5), 1) === 0
  })()
  let copies = state ?? new Float32Array(W * H * 4)
  if (stamp) {
    const old = copies
    const texel = (x: number, y: number): Rgba => {
      const i = (clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)) * 4
      return [old[i]!, old[i + 1]!, old[i + 2]!, old[i + 3]!]
    }
    const last = clamp(num(p, 'last') / 100, 0, 1)
    const grow = 1 + num(p, 'drift') / 100
    copies = new Float32Array(W * H * 4)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = load(x, y)
        let older = texel(x, y)
        if (Math.abs(num(p, 'drift')) > 0.001) {
          const qx = W / 2 + (x + 0.5 - W / 2) / grow
          const qy = H / 2 + (y + 0.5 - H / 2) / grow
          older = qx < 0 || qy < 0 || qx > W || qy > H ? [0, 0, 0, 0] : bilinear(texel, qx, qy)
        }
        const k = last * 0.8 * (n > 0 ? 1 : 0)
        const next = p['mode'] === 'blend' ? [0, 1, 2, 3].map((i) => (i < 3 ? c[i]! * c[3] : c[3]) * (1 - k) + older[i]! * k) : [...[0, 1, 2].map((i) => Math.max((p['mode'] === 'darken' ? 1 - c[i]! : c[i]!) * c[3], older[i]! * last)), 1]
        copies.set(next, (y * W + x) * 4)
      }
  }
  const k = clamp(num(p, 'amount') / 100, 0, 1)
  return {
    state: copies,
    at: (x, y) => {
      const c = load(x, y)
      const o = (y * W + x) * 4
      const e = (i: number) => copies[o + i]!
      const f = (i: number) => (p['mode'] === 'darken' ? Math.min(c[i]!, 1 - e(i) * k) : p['mode'] === 'blend' ? c[i]! + (e(i) / e(3) - c[i]!) * k * 0.6 : Math.max(c[i]!, e(i) * k))
      return [f(0), f(1), f(2), c[3]]
    }
  }
}
