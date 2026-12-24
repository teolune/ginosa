import type { EffectClock } from '../../engine/effects/types'
import { noteBeats } from '../shared/notes'
import { clamp, loader, num, type Params, type RefImage, type Reference } from '../shared/reference'

export function strobeOn(p: Params, clock: EffectClock): boolean {
  const share = clamp(num(p, 'hold') / 100, 0, 1)
  if (p['timing'] === 'always') return true
  if (p['timing'] === 'frames') {
    const every = Math.max(Math.floor(num(p, 'every') + 0.5), 1)
    return clock.frame - Math.floor(clock.frame / every) * every < Math.max(Math.floor(share * every + 0.5), 1)
  }
  const note = noteBeats(String(p['note']), clock)
  const at = clock.beat + clock.beatsPerFrame * 0.5
  return at - Math.floor(at / note + 0.001) * note < Math.max(share * note, clock.beatsPerFrame) - 0.001 * note
}

export function strobeReference(image: RefImage, p: Params, clock: EffectClock): Reference {
  const load = loader(image)
  if (!strobeOn(p, clock)) return load
  const k = clamp(num(p, 'amount') / 100, 0, 1)
  return (x, y) => {
    const c = load(x, y)
    const flash = (v: number) => (p['look'] === 'black' ? 0 : p['look'] === 'negative' ? 1 - v : 1)
    return [c[0] + (flash(c[0]) - c[0]) * k, c[1] + (flash(c[1]) - c[1]) * k, c[2] + (flash(c[2]) - c[2]) * k, c[3]]
  }
}
