import type { EffectManifest } from '../../engine/effects/types'
import { NOTE_OPTIONS, NOTES_WGSL } from '../shared/notes'
import shader from './shader.wgsl?raw'

/** Strobe (M19 part 2, decision 141): white, black or negative flashes in time. */
const strobe: EffectManifest = {
  id: 'strobe',
  name: 'Strobe',
  category: 'Impact',
  description: 'Flashes white, black or negative in time with the song. Fast flashing can set off seizures: warn viewers if you use a lot of it.',
  version: 1,
  colourSpace: 'display',
  time: 'per-frame',
  readsClock: true,
  mainParam: 'amount',
  onBeat: { moves: [{ param: 'amount', amount: 100 }], rest: { amount: 0, timing: 'always' } },
  presets: [
    { id: 'club', name: 'Club', description: 'White on every 1/16.', params: { note: '1/16', hold: 40 } },
    { id: 'blink', name: 'Blink', description: 'A frame of black on every beat.', params: { look: 'black', note: '1/4', hold: 0 } },
    { id: 'negative', name: 'Negative Flicker', description: 'Swaps with its negative on every 1/8.', params: { look: 'negative', note: '1/8' } },
    { id: 'every-other', name: 'Every Other Frame', description: 'As fast as it goes.', params: { timing: 'frames', every: 2, look: 'black' } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 100, min: 0, max: 100, unit: '%', decimals: 1, help: 'How much of the flash shows over the picture.' },
    { id: 'look', label: 'Flash', type: 'choice', default: 'white', options: [{ id: 'white', label: 'White' }, { id: 'black', label: 'Black' }, { id: 'negative', label: 'Negative' }] },
    { id: 'timing', label: 'Timing', type: 'choice', default: 'beat', options: [{ id: 'beat', label: 'On a note value' }, { id: 'frames', label: 'Every N frames' }, { id: 'always', label: 'Held on' }], help: 'Held on flashes only as Amount moves: for a Channel Rack channel, or keyframes.' },
    { id: 'note', label: 'Note', type: 'choice', default: '1/8', options: NOTE_OPTIONS, showIf: { param: 'timing', is: ['beat'] } },
    { id: 'every', label: 'Every N Frames', type: 'number', default: 4, min: 2, max: 48, decimals: 0, modulatable: false, showIf: { param: 'timing', is: ['frames'] } },
    { id: 'hold', label: 'Flash Length', type: 'number', default: 50, min: 0, max: 100, unit: '%', decimals: 1, showIf: { param: 'timing', is: ['beat', 'frames'] }, help: 'How much of each note it stays on for (never less than a frame).' }
  ],
  shader: NOTES_WGSL + shader
}

export default strobe
