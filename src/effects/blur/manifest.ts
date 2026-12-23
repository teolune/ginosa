import type { EffectManifest } from '../../engine/effects/types'
import blurH from './blur-h.wgsl?raw'
import blurV from './blur-v.wgsl?raw'
import common from './common.wgsl?raw'
import reduce from './reduce.wgsl?raw'
import shader from './shader.wgsl?raw'
import { blurSize } from './size'

/**
 * Blur (M19): a Gaussian blur in linear light, both ways or along one direction. Three passes
 * on a picture made smaller for big blurs (size.ts), so any amount costs about the same.
 */
const blur: EffectManifest = {
  id: 'blur',
  name: 'Blur',
  category: 'Stylize',
  description: 'Softens the picture evenly, or only along one direction.',
  version: 1,
  colourSpace: 'linear',
  time: 'per-frame',
  mainParam: 'amount',
  onBeat: { moves: [{ param: 'amount', amount: 30 }], rest: { amount: 0 } },
  presets: [
    { id: 'soft', name: 'Soft', description: 'Just takes the edge off.', params: { amount: 1.5 } },
    { id: 'dreamy', name: 'Dreamy', description: 'A clear blur you can still read the shapes through.', params: { amount: 8 } },
    { id: 'colour-wash', name: 'Colour Wash', description: 'Nothing left but colour: a background for text.', params: { amount: 60 } },
    { id: 'whip-pan', name: 'Whip Pan', description: 'A wide sideways smear, like a fast pan.', params: { amount: 40, direction: 'horizontal' } },
    { id: 'drop', name: 'Drop', description: 'Smeared up and down.', params: { amount: 40, direction: 'vertical' } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 10, min: 0, max: 100, unit: '%', decimals: 1, help: 'How far it spreads, as a share of the picture’s height (so it looks the same at any resolution). 0% is off.' },
    {
      id: 'direction',
      label: 'Direction',
      type: 'choice',
      default: 'both',
      options: [
        { id: 'both', label: 'Both ways' },
        { id: 'horizontal', label: 'Horizontal' },
        { id: 'vertical', label: 'Vertical' }
      ],
      help: 'Horizontal smears sideways, like a fast pan; Vertical smears up and down.'
    }
  ],
  passes: [
    { shader: common + reduce, size: blurSize },
    { shader: common + blurH, size: blurSize },
    { shader: common + blurV, size: blurSize }
  ],
  shader: common + shader
}

export default blur
