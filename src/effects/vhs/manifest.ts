import type { EffectManifest } from '../../engine/effects/types'
import random from '../shared/random.wgsl?raw'
import shader from './shader.wgsl?raw'

/** VHS & CRT (M19 part 2, decision 141): a worn tape on an old television. */
const vhs: EffectManifest = {
  id: 'vhs',
  name: 'VHS & CRT',
  category: 'Lo-fi',
  description: 'A worn video tape on an old television: wobble, tearing, bleeding colour, scanlines and a curved screen.',
  version: 1,
  colourSpace: 'display',
  time: 'per-frame',
  readsClock: true,
  mainParam: 'tracking',
  onBeat: { moves: [{ param: 'tracking', amount: 100 }, { param: 'wobble', amount: 100 }, { param: 'bleed', amount: 80 }], rest: { wobble: 0, tracking: 0, bleed: 0, soft: 0, noise: 0, fade: 0 } },
  presets: [
    { id: 'clean', name: 'Clean Tape', description: 'A good recording: soft, with a little colour bleed.', params: { wobble: 10, tracking: 0, bleed: 35, soft: 40, noise: 12, fade: 10 } },
    { id: 'worn', name: 'Worn Out', description: 'Played too many times.', params: { wobble: 70, tracking: 60, bleed: 90, soft: 80, noise: 70, fade: 35 } },
    { id: 'crt', name: 'Old Television', description: 'No tape faults: scanlines on a curved screen.', params: { wobble: 0, tracking: 0, bleed: 15, soft: 15, noise: 8, fade: 0, scanlines: 70, curve: 60 } },
    { id: 'cctv', name: 'Security Camera', description: 'Black and white, lined and noisy.', params: { wobble: 15, tracking: 10, bleed: 0, soft: 50, noise: 60, fade: 100, scanlines: 50 } }
  ],
  params: [
    { id: 'wobble', label: 'Wobble', type: 'number', default: 30, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tape', help: 'Lines that won’t sit still.' },
    { id: 'tracking', label: 'Tracking', type: 'number', default: 20, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tape', help: 'A band of torn, snowy lines that rolls up the picture. The higher, the taller and wilder.' },
    { id: 'bleed', label: 'Colour Bleed', type: 'number', default: 55, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tape', help: 'Colour smears to the right of where it should be.' },
    { id: 'soft', label: 'Softness', type: 'number', default: 45, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tape' },
    { id: 'noise', label: 'Noise', type: 'number', default: 30, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tape', help: 'Tape hiss, and white dropouts now and then.' },
    { id: 'fade', label: 'Colour Fade', type: 'number', default: 15, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tape', help: '100% is black and white.' },
    { id: 'scanlines', label: 'Scanlines', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, group: 'Television', help: 'Dark lines between the picture’s 240 rows. Previews under 360 lines tall don’t show them; exports do.' },
    { id: 'curve', label: 'Curved Screen', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, group: 'Television' }
  ],
  shader: random + shader
}

export default vhs
