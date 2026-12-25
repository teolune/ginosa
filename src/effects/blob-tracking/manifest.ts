import type { EffectManifest } from '../../engine/effects/types'
import random from '../shared/random.wgsl?raw'
import cells from './cells.wgsl?raw'
import { FONT_WGSL } from './font'
import links from './links.wgsl?raw'
import map from './map.wgsl?raw'
import score from './score.wgsl?raw'
import shader from './shader.wgsl?raw'
import { blobGrid, blobMap, SLOTS } from './size'
import slots from './slots.wgsl?raw'
import track from './track.wgsl?raw'

/**
 * Blob Tracking (M19 part 2, decision 141): boxes that lock onto what stands out, moves, is bright or dark, or
 * has a colour, and hold on to it from frame to frame, with their numbers, places and lines between them.
 * The tracking is real: each box keeps its slot, and its number, until it loses its target.
 */
const blobTracking: EffectManifest = {
  id: 'blob-tracking',
  name: 'Blob Tracking',
  category: 'Glitch',
  description: 'Boxes lock onto things in the picture and follow them, with numbers, coordinates and joining lines.',
  version: 1,
  colourSpace: 'display',
  time: 'stateful',
  mainParam: 'amount',
  // Past the end on purpose, so the boxes stay up for the first half of the fall before they go.
  onBeat: { moves: [{ param: 'amount', amount: 300 }, { param: 'retarget', amount: 100 }], rest: { amount: 0 } },
  presets: [
    { id: 'surveillance', name: 'Surveillance', description: 'Corners on whatever moves, with its number and place.', params: { follow: 'movement', shape: 'corners', lines: 'none', count: 10, size: 16 } },
    { id: 'web', name: 'Data Web', description: 'Lots of small crosses, all wired together.', params: { count: 30, size: 6, shape: 'cross', labels: 'none', lines: 'web', thickness: 1 } },
    { id: 'lenses', name: 'Magnifier', description: 'A few big boxes, each a close-up of what it’s on.', params: { count: 6, size: 24, inside: 'zoom', zoom: 220, thickness: 3, labels: 'id' } },
    { id: 'censor', name: 'Censor', description: 'Blocks over whatever moves, with no lines round them.', params: { follow: 'movement', count: 12, size: 20, shape: 'none', labels: 'none', lines: 'none', inside: 'pixels' } },
    { id: 'windows', name: 'Only the Boxes', description: 'Black, except inside the boxes.', params: { count: 24, size: 16, outside: 'black', labels: 'id', lines: 'none' } },
    { id: 'negative', name: 'Negative Boxes', description: 'The picture flips inside each box.', params: { count: 18, size: 12, inside: 'negative', labels: 'none' } },
    { id: 'targets', name: 'Red Targets', description: 'Rings on the brightest things, joined in order.', params: { follow: 'bright', shape: 'circle', colour: 'red', labels: 'none', lines: 'chain', count: 10, thickness: 2.5 } },
    { id: 'twitchy', name: 'Twitchy', description: 'Never holds on for long.', params: { count: 26, size: 8, steady: 10, life: 10, labels: 'id' } }
  ],
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 100, min: 0, max: 100, unit: '%', decimals: 1, help: 'How strongly it all shows. The tracking goes on at 0%, so boxes are in place when they come back.' },
    {
      id: 'follow',
      label: 'Follow',
      type: 'choice',
      default: 'standout',
      group: 'Tracking',
      options: [{ id: 'standout', label: 'What stands out' }, { id: 'movement', label: 'Movement' }, { id: 'bright', label: 'Bright parts' }, { id: 'dark', label: 'Dark parts' }, { id: 'colour', label: 'A colour' }],
      help: 'What stands out: detail against its surroundings, and movement. With Movement, a still picture has no boxes.'
    },
    { id: 'hue', label: 'Hue', type: 'angle', default: 30, group: 'Tracking', showIf: { param: 'follow', is: ['colour'] }, help: 'About 30° red, 90° yellow, 145° green, 250° blue, 305° violet, 350° pink.' },
    { id: 'count', label: 'Boxes', type: 'number', default: 14, min: 0, max: SLOTS, decimals: 0, group: 'Tracking', help: 'The most there can be. There are fewer when there’s less to follow.' },
    { id: 'size', label: 'Box Size', type: 'number', default: 12, min: 3, max: 50, unit: '%', decimals: 1, group: 'Tracking', help: 'About how big a thing to look for, as a share of the picture’s height. Each box then fits itself to its target.' },
    { id: 'sensitivity', label: 'Sensitivity', type: 'number', default: 60, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tracking', help: 'Higher follows fainter things.' },
    { id: 'steady', label: 'Steadiness', type: 'number', default: 60, min: 0, max: 100, unit: '%', decimals: 1, group: 'Tracking', help: 'Lower jitters more.' },
    { id: 'life', label: 'Let Go After', type: 'number', default: 0, min: 0, max: 250, unit: ' frames', decimals: 0, group: 'Tracking', help: 'About how long a box stays on one thing before it finds another. 0 holds on for as long as it can.' },
    { id: 'retarget', label: 'New Targets', type: 'number', default: 0, min: 0, max: 100, unit: '%', decimals: 0, group: 'Tracking', help: 'Each time this rises past 50%, every box lets go and finds something new. Link it to a Channel Rack channel.' },
    { id: 'shape', label: 'Shape', type: 'choice', default: 'box', group: 'Look', options: [{ id: 'box', label: 'Box' }, { id: 'corners', label: 'Corners' }, { id: 'cross', label: 'Cross' }, { id: 'circle', label: 'Circle' }, { id: 'boxcross', label: 'Box and cross' }, { id: 'none', label: 'None' }] },
    { id: 'labels', label: 'Labels', type: 'choice', default: 'both', group: 'Look', options: [{ id: 'none', label: 'None' }, { id: 'id', label: 'Number' }, { id: 'position', label: 'Coordinates' }, { id: 'both', label: 'Number and coordinates' }], help: 'The coordinates are real: the middle of the box, in pixels.' },
    { id: 'lines', label: 'Lines', type: 'choice', default: 'nearest', group: 'Look', options: [{ id: 'none', label: 'None' }, { id: 'nearest', label: 'To the nearest' }, { id: 'chain', label: 'In number order' }, { id: 'web', label: 'Web' }] },
    { id: 'colour', label: 'Colour', type: 'choice', default: 'white', group: 'Look', options: [{ id: 'white', label: 'White' }, { id: 'black', label: 'Black' }, { id: 'red', label: 'Red' }, { id: 'acid', label: 'Acid green' }, { id: 'yellow', label: 'Yellow' }, { id: 'violet', label: 'Violet' }, { id: 'negative', label: 'Negative of the picture' }], help: 'Negative shows up on anything, dark or bright.' },
    { id: 'thickness', label: 'Thickness', type: 'number', default: 2, min: 0.5, max: 20, decimals: 1, group: 'Look', help: 'In pixels of a 1080-line picture.' },
    { id: 'text', label: 'Text Size', type: 'number', default: 1.6, min: 0.6, max: 10, unit: '%', decimals: 1, group: 'Look' },
    { id: 'inside', label: 'Inside', type: 'choice', default: 'picture', group: 'Inside and Outside', options: [{ id: 'picture', label: 'The picture' }, { id: 'negative', label: 'Negative' }, { id: 'mono', label: 'Black and white' }, { id: 'pixels', label: 'Pixelated' }, { id: 'zoom', label: 'Zoomed in' }, { id: 'solid', label: 'Solid colour' }] },
    { id: 'zoom', label: 'Zoom', type: 'number', default: 200, min: 100, max: 800, unit: '%', decimals: 0, group: 'Inside and Outside', showIf: { param: 'inside', is: ['zoom'] } },
    {
      id: 'outside',
      label: 'Outside',
      type: 'choice',
      default: 'picture',
      group: 'Inside and Outside',
      options: [{ id: 'picture', label: 'The picture' }, { id: 'black', label: 'Black' }, { id: 'mono', label: 'Black and white' }, { id: 'clear', label: 'See-through' }],
      help: 'See-through shows the tracks beneath. To run any effect only inside the boxes: copy the clip onto the track above, put the effect on the copy, then Blob Tracking under it with this on See-through.'
    }
  ],
  passes: [
    { shader: cells, keep: 0, size: blobGrid },
    { shader: score, size: blobGrid },
    { shader: map, size: blobMap },
    { shader: random + slots + track, keep: 1, size: () => ({ width: SLOTS, height: 3 }) },
    { shader: slots + links, size: () => ({ width: SLOTS, height: 3 }) }
  ],
  shader: slots + FONT_WGSL + shader
}

export default blobTracking
