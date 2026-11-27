import { describe, expect, it } from 'vitest'
import { History } from '../history'
import { importMedia } from '../project/media-commands'
import type { MediaInfo, MediaItem } from '../project/media'
import { createProject } from '../project/model'
import { secondsToTicks } from '../time'
import { newAutomationClip, setAutomationPoints } from './automation-edits'
import { placeMedia, setClipProperties, type TimelineCommand } from './edits'
import { addAdjustmentLayer, addEffect, setEffectValues } from './effect-edits'
import { setAnimated, setValue } from './keyframe-edits'
import { videoLayersAt } from './render-plan'
import { effectSquares, effectStrength, shownScale } from './performance'
import { SOURCE_COLOURS } from './source-colours'

const s = secondsToTicks
let counter = 0
const ids = () => `pf-${++counter}`

function media(name: string, width = 3840, height = 2160): MediaItem {
  const info: MediaInfo = {
    container: 'mov',
    durationSeconds: 20,
    bitRate: null,
    video: { codec: 'hevc', profile: null, width, height, rotation: 0, frameRate: { num: 25, den: 1 }, frameCount: 500, pixelFormat: 'yuv420p10le', bitDepth: 10, colour: { primaries: null, transfer: null, matrix: null, range: 'tv' }, hdr: null, variableFrameRate: false, keyframeInterval: 1 },
    audio: null
  }
  return { id: `m-${name}`, name, kind: 'video', path: `/f/${name}`, fingerprint: { size: 1, mtimeMs: 1, sample: name }, info, binId: null, importedAt: '2026-11-01T00:00:00Z', marks: { in: null, out: null }, colour: { input: 'auto', lut: null } }
}

function setup() {
  const history = new History(createProject({ name: 'Perf', createId: ids }))
  history.dispatch(importMedia([media('a')]))
  const [V1, V2] = history.state.sequence.tracks.filter((t) => t.kind === 'video').map((t) => t.id)
  const run = <T extends TimelineCommand>(command: T): T => {
    if (!history.dispatch(command)) throw new Error(`${command.label} changed nothing`)
    return command
  }
  run(placeMedia({ mediaId: 'm-a', sourceIn: 0, sourceOut: s(8), at: 0, videoTrackId: V1!, audioTrackId: null, mode: 'overwrite' }, ids))
  const clip = () => history.state.sequence.clips.find((c) => c.kind === 'video' && !c.adjustment)!
  return { history, run, clip, V2: V2! }
}

describe('Performance slider: effects at the size they’re shown (decision 114)', () => {
  it('a 4K clip fitted to a 1080p frame is shown at half its size; zoomed in, at its own size or more', () => {
    const { run, clip } = setup()
    expect(clip().motion.scale).toBe(50)
    expect(shownScale(clip())).toBe(0.5)
    run(setClipProperties([clip().id], { motion: { scale: 120 } }))
    expect(shownScale(clip())).toBe(1.2)
    run(setClipProperties([clip().id], { motion: { scale: 40, scaleWidth: 150 } }))
    expect(shownScale(clip())).toBeCloseTo(0.6)
  })

  it('an animated Scale counts at the largest it reaches', () => {
    const { run, clip } = setup()
    run(setAnimated({ clipId: clip().id, effectId: null, param: 'scale' }, true, 0, ids))
    run(setValue({ clipId: clip().id, effectId: null, param: 'scale' }, 80, s(4), ids))
    expect(shownScale(clip())).toBe(0.8)
  })
})

describe('Performance Mode: the squares', () => {
  it('one per effect on a clip and one per adjustment layer, each as strong as its Mix and opacity', () => {
    const { run, clip, history, V2 } = setup()
    run(addEffect([clip().id], 'invert', null, ids))
    run(addEffect([clip().id], 'mosaic', null, ids))
    run(setEffectValues(clip().id, clip().effects[0]!.id, { mix: 40 }))
    run(addAdjustmentLayer({ trackId: V2, start: 0, duration: s(8) }, ids))
    const layer = history.state.sequence.clips.find((c) => c.adjustment)!
    run(addEffect([layer.id], 'invert', null, ids))
    run(setClipProperties([layer.id], { opacity: 50 }))
    const layers = videoLayersAt(history.state.sequence, history.state.media, s(2))
    const squares = effectSquares(history.state.sequence, layers, s(2))
    expect(squares.map((q) => [q.name, Math.round(q.level * 100) / 100])).toEqual([
      ['a › Invert', 0.4],
      ['a › Mosaic', 1],
      [layer.name, 0.5]
    ])
    // Each source its own colour from the list, in the order they were made.
    expect(squares.map((q) => [q.colour, q.numeral])).toEqual([[SOURCE_COLOURS[0], ''], [SOURCE_COLOURS[1], ''], [SOURCE_COLOURS[2], '']])
  })

  it('a linked value lights its square as far as it is through its range; an automation clip, as its curve', () => {
    const { run, clip, history } = setup()
    run(addEffect([clip().id], 'invert', null, ids))
    const stored = clip().effects[0]!
    // A link on Mix-like values is read from the effect's own linked params; with none linked, it's its Mix.
    expect(effectStrength(stored, { ...stored, mix: 100 })).toBe(1)
    const linked = { ...stored, modulation: { amount: [{ id: 'l', modulatorId: 'm' } as never] } }
    const now = { ...stored, params: { ...stored.params, amount: 25 } }
    expect(effectStrength(linked, now)).toBeCloseTo(0.25)
    const made = run(newAutomationClip({ at: s(1), duration: s(4), target: { clipId: clip().id, effectId: null, param: 'opacity' } }, ids))
    run(setAutomationPoints(made.clipId, [{ time: 0, value: 0, shape: 'single', tension: 0 }, { time: s(4), value: 1, shape: 'single', tension: 0 }]))
    const squares = effectSquares(history.state.sequence, videoLayersAt(history.state.sequence, history.state.media, s(3)), s(3))
    const auto = squares.find((q) => q.key === made.clipId)!
    expect(auto.level).toBeCloseTo(0.5, 2)
    // Outside its clip it's gone.
    expect(effectSquares(history.state.sequence, [], s(6)).some((q) => q.key === made.clipId)).toBe(false)
  })
})
