import type { ChoiceParam, EffectClock } from '../../engine/effects/types'
import { GRAIN_NOTES } from '../grain/notes'

/** Note lengths an effect can follow on the beat grid (Grain's list), as a choice, in WGSL and on the CPU. */
export const NOTE_OPTIONS: ChoiceParam['options'] = GRAIN_NOTES.map((n) => ({ id: n.id, label: n.label }))

export const NOTES_WGSL = `
fn noteBeats(index: u32) -> f32 {
  var notes = array<f32, ${GRAIN_NOTES.length}>(${GRAIN_NOTES.map((n) => n.beats.toFixed(9)).join(', ')});
  let beats = notes[min(index, ${GRAIN_NOTES.length - 1}u)];
  return select(beats, -beats * beatsPerBar(), beats < 0.0);
}
`

export function noteBeats(id: string, clock: EffectClock): number {
  const beats = GRAIN_NOTES.find((n) => n.id === id)?.beats ?? 1
  return beats < 0 ? -beats * clock.beatsPerBar : beats
}
