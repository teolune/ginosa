import { FLAT_CURVE } from '../../engine/effects/curves'
import type { EffectManifest } from '../../engine/effects/types'
import shader from './shader.wgsl?raw'

/**
 * Hue Curves (M16, decision 135): Lumetri's Hue Saturation Curves. Five curves, each a level
 * across its graph (the middle changes nothing), on OKLab hue, chroma (saturation) and lightness,
 * so turning a hue keeps its brightness. Each is read from the picture as it comes in, then all
 * apply together. reference.ts is the same maths on the CPU.
 */
const hueCurves: EffectManifest = {
  id: 'hue-curves',
  name: 'Hue Curves',
  category: 'Colour & Light',
  description: 'Changes colours by their hue, brightness or saturation: Lumetri’s hue saturation curves.',
  version: 1,
  colourSpace: 'oklab',
  time: 'per-frame',
  params: [
    { id: 'hueSat', label: 'Hue vs Sat', type: 'curve', shape: 'hue', axis: 'hue', changes: 'saturation', default: FLAT_CURVE, group: 'Curves', help: 'Saturation by hue: up (to twice) or down (to grey) for the colours under each point.' },
    { id: 'hueHue', label: 'Hue vs Hue', type: 'curve', shape: 'hue', axis: 'hue', changes: 'hue', default: FLAT_CURVE, group: 'Curves', help: 'Turns colours of one hue into another: up or down to the top or bottom is half way round the wheel.' },
    { id: 'hueLuma', label: 'Hue vs Luma', type: 'curve', shape: 'hue', axis: 'hue', changes: 'lightness', default: FLAT_CURVE, group: 'Curves', help: 'Brightens (up, by half) or darkens (down, by half) the colours of each hue. Greys stay as they are.' },
    { id: 'lumaSat', label: 'Luma vs Sat', type: 'curve', shape: 'flat', axis: 'luma', changes: 'saturation', default: FLAT_CURVE, group: 'Curves', help: 'Saturation by brightness: shadows on the left, highlights on the right.' },
    { id: 'satSat', label: 'Sat vs Sat', type: 'curve', shape: 'flat', axis: 'sat', changes: 'saturation', default: FLAT_CURVE, group: 'Curves', help: 'Saturation by saturation: dull colours on the left, vivid ones on the right.' }
  ],
  shader
}

export default hueCurves
