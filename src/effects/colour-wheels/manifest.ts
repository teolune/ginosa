import type { EffectManifest, ParamSpec } from '../../engine/effects/types'
import shader from './shader.wgsl?raw'

const WHEELS = [
  { id: 'shadows', label: 'Shadows', what: 'the darks (lift: black moves, white stays)' },
  { id: 'midtones', label: 'Midtones', what: 'the middle tones (gamma: black and white stay)' },
  { id: 'highlights', label: 'Highlights', what: 'the brights (gain: white moves, black stays)' }
] as const

const params: ParamSpec[] = WHEELS.flatMap((w): ParamSpec[] => [
  { id: `${w.id}Hue`, label: 'Hue', type: 'angle', default: 0, group: w.label, help: `The colour ${w.what} are pushed towards: the angle of the wheel’s puck, as on the vectorscope.` },
  { id: `${w.id}Amount`, label: 'Amount', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 1, group: w.label, help: `How far ${w.what} are pushed towards the colour: the puck’s distance from the centre.` },
  { id: `${w.id}Luma`, label: 'Luminance', type: 'number', default: 0, min: -100, max: 100, decimals: 1, group: w.label, help: `Brighter (+) or darker (−) ${w.what}.` }
])

/**
 * Colour Wheels (M16, decision 135): Lumetri's Shadows, Midtones and Highlights wheels. Each is
 * a colour push (a hue and an amount, the puck on the wheel) and a luminance; underneath they
 * are lift, gamma and gain on display values, as in Resolve. The colour of a push is the
 * vectorscope's direction for its hue, with no change of luma (Rec.709 Y′CbCr), so the wheels
 * and the scope agree. reference.ts is the same maths on the CPU.
 */
const colourWheels: EffectManifest = {
  id: 'colour-wheels',
  name: 'Colour Wheels',
  category: 'Colour & Light',
  description: 'Shadows, midtones and highlights wheels: push each towards a colour, brighter or darker.',
  version: 1,
  colourSpace: 'display',
  time: 'per-frame',
  mainParam: 'shadowsAmount',
  params,
  wheels: WHEELS.map((w) => ({ group: w.label, hue: `${w.id}Hue`, amount: `${w.id}Amount`, luma: `${w.id}Luma` })),
  shader
}

export default colourWheels
