import type { EffectManifest } from '../../engine/effects/types'
import blurH from './blur-h.wgsl?raw'
import blurV from './blur-v.wgsl?raw'
import bright from './bright.wgsl?raw'
import common from './common.wgsl?raw'
import shader from './shader.wgsl?raw'
import { glowPairSize, glowSize } from './size'

/**
 * Glow (M19 part 2, decision 141): the bright parts of the picture blurred twice, tight and wide, and added
 * back as light. Works on a smaller picture for wide glows, as Blur does.
 */
const glow: EffectManifest = {
  id: 'glow',
  name: 'Glow',
  category: 'Impact',
  description: 'Light spills out of the bright parts of the picture, in their own colour or one you choose.',
  version: 1,
  colourSpace: 'linear',
  time: 'per-frame',
  mainParam: 'amount',
  onBeat: { moves: [{ param: 'amount', amount: 200 }], rest: { amount: 0, threshold: 45 } },
  presets: [
    { id: 'halation', name: 'Halation', description: 'A tight red halo round highlights, as on film.', params: { amount: 60, threshold: 75, radius: 8, tint: 80, hue: 30 } },
    { id: 'dream', name: 'Dream', description: 'Everything soft and lifted.', params: { amount: 70, threshold: 30, radius: 45 } },
    { id: 'neon', name: 'Neon', description: 'Strong and close: for signs, lights and jewellery.', params: { amount: 180, threshold: 70, radius: 18 } },
    { id: 'violet', name: 'Violet Haze', description: 'Wide purple light.', params: { amount: 120, threshold: 50, radius: 60, tint: 90, hue: 305 } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 80, min: 0, max: 400, unit: '%', decimals: 1 },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 60, min: 0, max: 100, unit: '%', decimals: 1, help: 'Only parts brighter than this glow. Lower it and more of the picture does.' },
    { id: 'radius', label: 'Radius', type: 'number', default: 25, min: 1, max: 100, unit: '%', decimals: 1, help: 'How far the light spreads (a share of the picture’s height, as Blur’s Amount).' },
    { id: 'tint', label: 'Tint', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, help: '0% keeps the colour of what’s glowing; 100% is all Tint Hue.' },
    { id: 'hue', label: 'Tint Hue', type: 'angle', default: 305, help: 'About 30° red, 90° yellow, 145° green, 250° blue, 305° violet, 350° pink.' }
  ],
  passes: [
    { shader: common + bright, size: glowSize },
    { shader: common + blurH, size: glowPairSize },
    { shader: common + blurV, size: glowPairSize }
  ],
  shader: common + shader
}

export default glow
