import type { EffectManifest } from '../../engine/effects/types'
import mirror from '../shared/mirror.wgsl?raw'
import shader from './shader.wgsl?raw'

/** RGB Split (M19 part 2, decision 141): the red, green and blue pictures pulled apart. */
const rgbSplit: EffectManifest = {
  id: 'rgb-split',
  name: 'RGB Split',
  category: 'Glitch',
  description: 'Pulls the red and blue pictures apart, sideways or out from the centre.',
  version: 1,
  colourSpace: 'display',
  time: 'per-frame',
  mainParam: 'amount',
  onBeat: { moves: [{ param: 'amount', amount: 3 }], rest: { amount: 0 } },
  presets: [
    { id: 'lens', name: 'Cheap Lens', description: 'Soft colour fringes that grow towards the corners.', params: { amount: 0.8, style: 'centre', smear: 60 } },
    { id: 'three-d', name: '3D Glasses', description: 'Red to one side, cyan to the other.', params: { amount: 1.2, colours: 'red-cyan' } },
    { id: 'torn', name: 'Torn Apart', description: 'The three pictures far enough apart to read each one.', params: { amount: 5 } },
    { id: 'falling', name: 'Falling', description: 'Split up and down, smeared.', params: { amount: 3, angle: 90, smear: 50 } },
    { id: 'toxic', name: 'Toxic', description: 'Green against magenta, streaming out from the centre.', params: { amount: 3, style: 'centre', colours: 'green-magenta', smear: 80 } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1.2, min: 0, max: 25, unit: '%', decimals: 2, help: 'How far each colour moves, as a share of the picture’s height (so it looks the same at any resolution).' },
    { id: 'style', label: 'Style', type: 'choice', default: 'sideways', options: [{ id: 'sideways', label: 'Along a line' }, { id: 'centre', label: 'Out from the centre' }] },
    { id: 'angle', label: 'Angle', type: 'angle', default: 0, showIf: { param: 'style', is: ['sideways'] }, help: '0° is left and right, 90° up and down.' },
    { id: 'colours', label: 'Colours', type: 'choice', default: 'red-blue', options: [{ id: 'red-blue', label: 'Red | Blue' }, { id: 'red-cyan', label: 'Red | Cyan' }, { id: 'green-magenta', label: 'Green | Magenta' }] },
    { id: 'smear', label: 'Smear', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, help: 'Blurs each colour along the way it moves.' }
  ],
  shader: mirror + shader
}

export default rgbSplit
