import type { EffectManifest } from '../../engine/effects/types'
import { NOTE_OPTIONS, NOTES_WGSL } from '../shared/notes'
import common from './common.wgsl?raw'
import copies from './copies.wgsl?raw'
import shader from './shader.wgsl?raw'

/**
 * Echo (M19 part 2, decision 141): frozen copies of the picture, one every few frames or on a note, that
 * stay behind a movement and fade. (Feedback smears every frame; Echo's copies are separate.)
 */
const echo: EffectManifest = {
  id: 'echo',
  name: 'Echo',
  category: 'Impact',
  description: 'Leaves frozen copies behind a movement, one every few frames or on the beat, that fade away.',
  version: 1,
  colourSpace: 'display',
  time: 'stateful',
  readsClock: true,
  mainParam: 'amount',
  onBeat: { moves: [{ param: 'amount', amount: 100 }], rest: { amount: 0, every: 3 } },
  presets: [
    { id: 'steps', name: 'Dance Steps', description: 'A copy on every 1/16, against a dark background.', params: { timing: 'beat', note: '1/16', last: 80 } },
    { id: 'shadow', name: 'Shadow Clones', description: 'Dark copies, against a light background.', params: { mode: 'darken', every: 5, last: 80 } },
    { id: 'drunk', name: 'Double Vision', description: 'The picture mixed with itself a moment ago.', params: { mode: 'blend', every: 4, last: 60, amount: 90 } },
    { id: 'tunnel', name: 'Echo Tunnel', description: 'Each copy grows, streaming outwards.', params: { every: 3, last: 88, drift: 8 } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 85, min: 0, max: 100, unit: '%', decimals: 1, help: 'How strongly the copies show.' },
    { id: 'last', label: 'Copies Last', type: 'number', default: 75, min: 0, max: 99, unit: '%', decimals: 1, help: 'How much of a copy is left when the next one is made.' },
    { id: 'timing', label: 'Timing', type: 'choice', default: 'frames', options: [{ id: 'frames', label: 'Every N frames' }, { id: 'beat', label: 'On a note value' }] },
    { id: 'every', label: 'Every N Frames', type: 'number', default: 5, min: 1, max: 60, decimals: 0, modulatable: false, showIf: { param: 'timing', is: ['frames'] } },
    { id: 'note', label: 'Note', type: 'choice', default: '1/8', options: NOTE_OPTIONS, showIf: { param: 'timing', is: ['beat'] } },
    { id: 'mode', label: 'Copies', type: 'choice', default: 'lighten', options: [{ id: 'lighten', label: 'Lighter parts (dark backgrounds)' }, { id: 'darken', label: 'Darker parts (light backgrounds)' }, { id: 'blend', label: 'All of the picture' }] },
    { id: 'drift', label: 'Drift', type: 'number', default: 0, min: -50, max: 50, unit: '%', decimals: 1, help: 'Each copy grows this much as the next is made (below 0 it shrinks).' }
  ],
  passes: [{ shader: NOTES_WGSL + common + copies, keep: 0, size: (input) => ({ width: input.width, height: input.height }) }],
  shader
}

export default echo
