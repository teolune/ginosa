import type { EffectManifest } from '../../engine/effects/types'
import random from '../shared/random.wgsl?raw'
import common from './common.wgsl?raw'
import runs from './runs.wgsl?raw'
import shader from './shader.wgsl?raw'
import { sortSize } from './size'
import sorted from './sorted.wgsl?raw'
import strips from './strips.wgsl?raw'

/** Pixel Sort (M19 part 2, decision 141): stretches of pixels put in order of brightness, so they melt into streaks. */
const pixelSort: EffectManifest = {
  id: 'pixel-sort',
  name: 'Pixel Sort',
  category: 'Glitch',
  description: 'Puts stretches of pixels in order of brightness, so parts of the picture melt into long streaks.',
  version: 1,
  colourSpace: 'display',
  time: 'per-frame',
  mainParam: 'streak',
  onBeat: { moves: [{ param: 'streak', amount: 45 }], rest: { streak: 0, low: 12, high: 95 } },
  presets: [
    { id: 'melt', name: 'Melt', description: 'Nearly everything runs downwards.', params: { streak: 70, low: 10, high: 95 } },
    { id: 'highlights', name: 'Bright Parts Only', description: 'Only lights and skin streak.', params: { streak: 45, low: 55, high: 100 } },
    { id: 'shadows', name: 'Shadows Only', description: 'Only the darks streak; faces stay whole.', params: { streak: 60, low: 3, high: 32 } },
    { id: 'wind', name: 'Wind', description: 'Sideways, in fine lines.', params: { streak: 30, direction: 'right', thickness: 1 } },
    { id: 'barcode', name: 'Barcode', description: 'Thick bars, all the same length.', params: { streak: 50, low: 5, high: 98, thickness: 12, ragged: 0 } }
  ],
  params: [
    { id: 'streak', label: 'Streak Length', type: 'number', default: 30, min: 0, max: 100, unit: '%', decimals: 1, help: 'The longest a streak can be, as a share of the picture along it. 0% is off.' },
    { id: 'low', label: 'Darkest', type: 'number', default: 25, min: 0, max: 100, unit: '%', decimals: 1, help: 'Pixels darker than this stay put and break the streaks.' },
    { id: 'high', label: 'Brightest', type: 'number', default: 85, min: 0, max: 100, unit: '%', decimals: 1, help: 'Pixels brighter than this stay put and break the streaks.' },
    { id: 'direction', label: 'Brightest Goes', type: 'choice', default: 'down', options: [{ id: 'down', label: 'Down' }, { id: 'up', label: 'Up' }, { id: 'right', label: 'Right' }, { id: 'left', label: 'Left' }] },
    { id: 'thickness', label: 'Thickness', type: 'number', default: 1.5, min: 1, max: 60, decimals: 1, help: 'How wide each streak is, in pixels of a 1080-line picture.' },
    { id: 'ragged', label: 'Ragged Ends', type: 'number', default: 60, min: 0, max: 100, unit: '%', decimals: 1, help: 'How much the streaks’ lengths differ from one another.' }
  ],
  passes: [
    { shader: common + strips, size: sortSize },
    { shader: random + common + runs, size: sortSize },
    { shader: common + sorted, size: sortSize }
  ],
  shader: common + shader
}

export default pixelSort
