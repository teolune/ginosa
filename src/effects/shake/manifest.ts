import type { EffectManifest } from '../../engine/effects/types'
import mirror from '../shared/mirror.wgsl?raw'
import random from '../shared/random.wgsl?raw'
import shader from './shader.wgsl?raw'

/** Shake (M19 part 2, decision 141): camera shake with motion blur; the edges are mirrored, so none show. */
const shake: EffectManifest = {
  id: 'shake',
  name: 'Shake',
  category: 'Impact',
  description: 'Shakes the camera, with motion blur. The picture is mirrored past its edges, so no gaps show.',
  version: 1,
  colourSpace: 'display',
  time: 'per-frame',
  readsClock: true,
  mainParam: 'amount',
  onBeat: { moves: [{ param: 'amount', amount: 6 }, { param: 'rotation', amount: 2 }], rest: { amount: 0, rotation: 0, every: 1, style: 'jerky' } },
  presets: [
    { id: 'handheld', name: 'Handheld', description: 'A slow drift, as if someone’s holding it.', params: { amount: 0.8, rotation: 0.4, every: 12, blur: 0 } },
    { id: 'speakers', name: 'Next to the Speakers', description: 'A fast, small rattle.', params: { amount: 0.7, rotation: 0.2, every: 1, style: 'jerky' } },
    { id: 'earthquake', name: 'Earthquake', description: 'Big, rough and turning.', params: { amount: 6, rotation: 3, zoom: 12, every: 2, blur: 80 } },
    { id: 'side', name: 'Side to Side', description: 'Only left and right.', params: { amount: 4, rotation: 0, every: 2, direction: 'sideways', blur: 80 } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1.5, min: 0, max: 30, unit: '%', decimals: 2, help: 'How far it moves, as a share of the picture’s height.' },
    { id: 'rotation', label: 'Tilt', type: 'number', default: 0.6, min: 0, max: 45, unit: '°', decimals: 2, help: 'How far it turns, either way.' },
    { id: 'zoom', label: 'Zoom', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, help: 'How much closer it jumps at most.' },
    { id: 'every', label: 'Every N Frames', type: 'number', default: 2, min: 1, max: 48, decimals: 0, modulatable: false, help: 'How often it finds a new place: 1 is the fastest.' },
    { id: 'style', label: 'Style', type: 'choice', default: 'smooth', options: [{ id: 'smooth', label: 'Smooth' }, { id: 'jerky', label: 'Jerky' }], help: 'Smooth glides from place to place; Jerky jumps.' },
    { id: 'direction', label: 'Direction', type: 'choice', default: 'both', options: [{ id: 'both', label: 'Every way' }, { id: 'sideways', label: 'Left and right' }, { id: 'updown', label: 'Up and down' }] },
    { id: 'blur', label: 'Motion Blur', type: 'number', default: 50, min: 0, max: 100, unit: '%', decimals: 1, help: 'How long the shutter stays open: 50% is what a film camera does.' },
    { id: 'seed', label: 'Seed', type: 'number', default: 0, min: 0, max: 999, decimals: 0, modulatable: false, help: 'A different seed shakes differently.' }
  ],
  shader: random + mirror + shader
}

export default shake
