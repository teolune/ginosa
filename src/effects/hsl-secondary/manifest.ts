import type { EffectManifest, ParamValue } from '../../engine/effects/types'
import key from './key.wgsl?raw'
import blurH from './blur-h.wgsl?raw'
import blurV from './blur-v.wgsl?raw'
import common from './common.wgsl?raw'
import shader from './shader.wgsl?raw'
import { pickedKey } from './reference'

/**
 * HSL Secondary (M16, decision 135): Lumetri's. A key picks colours by hue, saturation and
 * lightness (OKLab hue, chroma and L), each a range with soft edges; Denoise steadies it and
 * Blur softens it (two passes); Show Mask shows it; the correction then applies to what it
 * keeps. Pick Colour sets the key from a colour in the Program monitor. reference.ts is the same
 * maths on the CPU (for a flat colour: Sharpen, Denoise and Blur only change edges).
 */
const hslSecondary: EffectManifest = {
  id: 'hsl-secondary',
  name: 'HSL Secondary',
  category: 'Colour & Light',
  description: 'Picks out colours by hue, saturation and lightness and corrects just those: a sky, skin, a jacket.',
  version: 1,
  colourSpace: 'linear',
  time: 'per-frame',
  mainParam: 'saturation',
  onBeat: { moves: [{ param: 'saturation', amount: 80 }], rest: {} },
  params: [
    { id: 'hueOn', label: 'Hue', type: 'toggle', default: true, group: 'Key', help: 'Key on hue. Greys have no hue, so with this on they stay out.' },
    { id: 'hueCentre', label: 'Hue Centre', type: 'angle', default: 30, group: 'Key', help: 'The hue to pick (OKLab hue: reds about 30°, yellows 100°, greens 140°, cyans 195°, blues 265°, magentas 330°).', showIf: { param: 'hueOn', is: ['true'] } },
    { id: 'hueRange', label: 'Hue Range', type: 'number', default: 30, min: 0, max: 180, unit: '°', decimals: 1, group: 'Key', help: 'How far either side of the centre is picked fully.', showIf: { param: 'hueOn', is: ['true'] } },
    { id: 'hueSoft', label: 'Hue Softness', type: 'number', default: 20, min: 0, max: 180, unit: '°', decimals: 1, group: 'Key', help: 'How far beyond the range it fades out.', showIf: { param: 'hueOn', is: ['true'] } },
    { id: 'satOn', label: 'Saturation', type: 'toggle', default: true, group: 'Key', help: 'Key on saturation.' },
    { id: 'satLow', label: 'Sat Low', type: 'number', default: 10, min: 0, max: 100, unit: '%', decimals: 1, group: 'Key', showIf: { param: 'satOn', is: ['true'] } },
    { id: 'satHigh', label: 'Sat High', type: 'number', default: 100, min: 0, max: 100, unit: '%', decimals: 1, group: 'Key', showIf: { param: 'satOn', is: ['true'] } },
    { id: 'satSoft', label: 'Sat Softness', type: 'number', default: 10, min: 0, max: 100, unit: '%', decimals: 1, group: 'Key', showIf: { param: 'satOn', is: ['true'] } },
    { id: 'lumOn', label: 'Lightness', type: 'toggle', default: true, group: 'Key', help: 'Key on lightness.' },
    { id: 'lumLow', label: 'Light Low', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, group: 'Key', showIf: { param: 'lumOn', is: ['true'] } },
    { id: 'lumHigh', label: 'Light High', type: 'number', default: 100, min: 0, max: 100, unit: '%', decimals: 1, group: 'Key', showIf: { param: 'lumOn', is: ['true'] } },
    { id: 'lumSoft', label: 'Light Softness', type: 'number', default: 10, min: 0, max: 100, unit: '%', decimals: 1, group: 'Key', showIf: { param: 'lumOn', is: ['true'] } },
    { id: 'denoise', label: 'Denoise', type: 'number', default: 0, min: 0, max: 100, decimals: 1, group: 'Refine', help: 'Keys on the colour averaged over a few pixels, so grain and noise don’t speckle the key.' },
    { id: 'blur', label: 'Blur', type: 'number', default: 0, min: 0, max: 40, unit: ' px', decimals: 1, pixels: true, group: 'Refine', help: 'Softens the key’s edges.' },
    {
      id: 'showMask',
      label: 'Show Mask',
      type: 'choice',
      default: 'off',
      options: [
        { id: 'off', label: 'Off' },
        { id: 'colourGrey', label: 'Colour on grey' },
        { id: 'colourBlack', label: 'Colour on black' },
        { id: 'whiteBlack', label: 'White on black' }
      ],
      group: 'Refine',
      help: 'Shows what the key picks, while you set it. Remember to turn it off.'
    },
    { id: 'invert', label: 'Invert', type: 'toggle', default: false, group: 'Refine', help: 'Corrects everything but what the key picks.' },
    { id: 'wheelHue', label: 'Hue', type: 'angle', default: 0, group: 'Correction', help: 'The colour the picked colours are pushed towards (the wheel’s puck, as on the vectorscope).' },
    { id: 'wheelAmount', label: 'Amount', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, group: 'Correction' },
    { id: 'temperature', label: 'Temperature', type: 'number', default: 0, min: -100, max: 100, decimals: 1, group: 'Correction', help: 'Warmer (+) or cooler (−), as Basic Correction’s.' },
    { id: 'tint', label: 'Tint', type: 'number', default: 0, min: -100, max: 100, decimals: 1, group: 'Correction', help: 'Towards magenta (+) or green (−), as Basic Correction’s.' },
    { id: 'contrast', label: 'Contrast', type: 'number', default: 0, min: -100, max: 100, decimals: 1, group: 'Correction' },
    { id: 'sharpen', label: 'Sharpen', type: 'number', default: 0, min: 0, max: 100, decimals: 1, group: 'Correction' },
    { id: 'saturation', label: 'Saturation', type: 'number', default: 100, min: 0, max: 200, unit: '%', decimals: 1, group: 'Correction', help: '0% turns the picked colours grey; 200% doubles them.' }
  ],
  wheels: [{ group: 'Correction', hue: 'wheelHue', amount: 'wheelAmount' }],
  pickColour: (rgb, params: Record<string, ParamValue>) => pickedKey(rgb, params),
  passes: [
    { shader: common + key, size: (input) => input },
    { shader: blurH, size: (input) => input },
    { shader: blurV, size: (input) => input }
  ],
  shader: common + shader
}

export default hslSecondary
