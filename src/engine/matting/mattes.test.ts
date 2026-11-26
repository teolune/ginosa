import { afterEach, describe, expect, it } from 'vitest'
import { History } from '../history'
import { importMedia } from '../project/media-commands'
import { DEFAULT_COLOUR, type MediaInfo, type MediaItem } from '../project/media'
import { createProject } from '../project/model'
import { parseProject, serializeProject } from '../project/serialize'
import { secondsToTicks } from '../time'
import { moveClips, placeMedia, setClipProperties, trimClips, type TimelineCommand } from '../timeline/edits'
import { addEffect } from '../timeline/effect-edits'
import { addMatte, addShape, setEffectMask, setMatte, setShapeValues } from '../timeline/mask-edits'
import { MAX_FRAME_MATTES, videoLayersAt } from '../timeline/render-plan'
import { stateLayers } from '../timeline/temporal'
import { frameKeys } from '../render/frame-keys'
import { maskAlpha, resolveShape, type ResolvedShape } from '../masks/masks'
import { matteInputSequence, matteKey, matteSize, matteSpan, matteStore, roughInSource, roughPolygon, type ReadyMatte } from './mattes'

const s = secondsToTicks
let counter = 0
const ids = () => `mt-${++counter}`

function media(name: string, width = 1920, height = 1080): MediaItem {
  const info: MediaInfo = {
    container: 'mov',
    durationSeconds: 20,
    bitRate: null,
    video: { codec: 'h264', profile: null, width, height, rotation: 0, frameRate: { num: 25, den: 1 }, frameCount: 500, pixelFormat: 'yuv420p', bitDepth: 8, colour: { primaries: null, transfer: null, matrix: null, range: 'tv' }, hdr: null, variableFrameRate: false, keyframeInterval: 1 },
    audio: null
  }
  return { id: `m-${name}`, name, kind: 'video', path: `/f/${name}`, fingerprint: { size: 1, mtimeMs: 1, sample: name }, info, binId: null, importedAt: '2026-11-01T00:00:00Z', marks: { in: null, out: null }, colour: { input: 'auto', lut: null } }
}

/** A clip from 2 s to 8 s on V1 with Invert, its AI Matte outlined at 4 s and used by Invert. */
function setup() {
  const history = new History(createProject({ name: 'Matte', createId: ids }))
  history.dispatch(importMedia([media('person')]))
  const [V1] = history.state.sequence.tracks.filter((t) => t.kind === 'video').map((t) => t.id)
  const run = <T extends TimelineCommand>(command: T): T => {
    if (!history.dispatch(command)) throw new Error(`${command.label} changed nothing`)
    return command
  }
  run(placeMedia({ mediaId: 'm-person', sourceIn: s(1), sourceOut: s(7), at: s(2), videoTrackId: V1!, audioTrackId: null, mode: 'overwrite' }, ids))
  const clip = () => history.state.sequence.clips.find((c) => c.kind === 'video')!
  run(addEffect([clip().id], 'invert', null, ids))
  const made = run(addMatte(clip().id, s(4), null, { clipId: clip().id, effectId: clip().effects[0]!.id }, ids))
  const mask = () => history.state.sequence.masks.find((m) => m.id === made.maskId)!
  const shape = () => mask().shapes.find((x) => x.id === made.shapeId)!
  const key = () => matteKey(history.state.sequence, history.state.media, shape())
  return { history, run, clip, mask, shape, key, made, V1: V1! }
}

/** A finished matte for the current key (as the matte controller would record it). */
function ready(key: string, frames = 150): ReadyMatte {
  const item = { ...media(`matte-${key}`), id: `matte:${key}`, colour: DEFAULT_COLOUR }
  const matte = { key, path: `/cache/mattes/${key}.mp4`, item, frames }
  matteStore.set(matte)
  return matte
}

afterEach(() => matteStore.clear())

describe('AI Matte: the shape', () => {
  it('is added round the clip’s centre, outlined on the playhead’s frame, and used by the effect', () => {
    const { clip, shape, made } = setup()
    expect(shape()).toMatchObject({ kind: 'matte', feather: 0, position: [960, 540], size: [432, 864], matte: { clipId: clip().id, offset: s(2), rough: 'ellipse', quality: 'standard', auto: false } })
    expect(clip().effects[0]!.mask).toEqual({ id: made.maskId, invert: false })
    // Until its matte is ready it's its rough shape.
    expect(resolveShape(shape(), s(4))).toMatchObject({ kind: 'ellipse', position: [960, 540], matte: { shapeId: made.shapeId } })
  })

  it('changes its rough shape, quality and outline frame; the outline must be on its clip', () => {
    const { history, run, shape, made } = setup()
    run(setMatte(made.maskId, made.shapeId, { rough: 'path', quality: 'best' }))
    expect(shape().matte).toMatchObject({ rough: 'path', quality: 'best' })
    expect(resolveShape(shape(), 0).kind).toBe('path')
    run(setMatte(made.maskId, made.shapeId, { at: s(7) }))
    expect(shape().matte!.offset).toBe(s(5))
    expect(() => history.dispatch(setMatte(made.maskId, made.shapeId, { at: s(9) }))).toThrow(/onto its clip/)
    expect(() => history.dispatch(addMatte(history.state.sequence.clips[0]!.id, s(30), 'nope', null, ids))).toThrow()
  })

  it('reads back from a project file, and a bad one is a clear error', () => {
    const { history, shape } = setup()
    const text = serializeProject(history.state)
    expect(parseProject(text).sequence.masks[0]!.shapes[0]!.matte).toEqual(shape().matte)
    const broken = text.replace(/"rough":\s*"ellipse"/, '"rough": "star"')
    expect(broken).not.toBe(text)
    expect(() => parseProject(broken)).toThrow(/rough should be rectangle, ellipse or path/)
  })

  it('a second shape (a rectangle) can be added beside it', () => {
    const { run, mask, made } = setup()
    run(addShape(made.maskId, 'rectangle', ids))
    expect(mask().shapes.map((x) => x.kind)).toEqual(['matte', 'rectangle'])
  })
})

describe('AI Matte: what it depends on', () => {
  it('its span is the clip’s frames, with the outline frame from the clip’s start', () => {
    const { history, clip, shape } = setup()
    expect(matteSpan(history.state.sequence, clip(), shape().matte!)).toEqual({ start: s(2), frames: 150, key: 50 })
  })

  it('works at the quality’s size, never above the clip’s own', () => {
    expect(matteSize({ width: 1920, height: 1080 }, 'standard')).toEqual({ width: 1280, height: 720 })
    expect(matteSize({ width: 1920, height: 1080 }, 'fast')).toEqual({ width: 960, height: 540 })
    expect(matteSize({ width: 3840, height: 2160 }, 'best')).toEqual({ width: 1920, height: 1080 })
    expect(matteSize({ width: 1080, height: 1920 }, 'standard')).toEqual({ width: 720, height: 1280 })
    expect(matteSize({ width: 640, height: 360 }, 'best')).toEqual({ width: 640, height: 360 })
  })

  it('keeps its key when the clip moves along the timeline or its look changes; trimming, the rough shape, quality or the outline frame start a new one', () => {
    const { run, clip, key, made } = setup()
    const first = key()
    run(moveClips({ clipIds: [clip().id], delta: s(3), trackOffset: 0, mode: 'overwrite', copy: false }))
    expect(clip().start).toBe(s(5))
    expect(key()).toBe(first)
    run(setClipProperties([clip().id], { opacity: 50 }))
    expect(key()).toBe(first)
    run(trimClips({ clipIds: [clip().id], edge: 'in', delta: s(1) }))
    const trimmed = key()
    expect(trimmed).not.toBe(first)
    run(setShapeValues(made.maskId, made.shapeId, { size: [300, 800] }, 0))
    const resized = key()
    expect(resized).not.toBe(trimmed)
    run(setMatte(made.maskId, made.shapeId, { quality: 'fast' }))
    expect(key()).not.toBe(resized)
  })

  it('its rough shape in the clip’s own pixels follows the clip’s Motion, at the working size', () => {
    const { history, run, clip, shape, made } = setup()
    run(setClipProperties([clip().id], { motion: { scale: 50, positionX: 480, positionY: 270 } }))
    run(setShapeValues(made.maskId, made.shapeId, { position: [480, 270], size: [200, 400] }, 0))
    const polygon = roughPolygon(shape(), s(4))
    expect(polygon.length).toBe(128)
    const inSource = roughInSource(history.state.sequence, clip(), shape(), { width: 1280, height: 720 }, { width: 1920, height: 1080 })!
    // The frame's 200 × 400 ellipse at the clip's centre is 400 × 800 of the clip's pixels, here at 2/3 size.
    const xs = Array.from(inSource).filter((_, i) => i % 2 === 0)
    const ys = Array.from(inSource).filter((_, i) => i % 2 === 1)
    expect(Math.min(...xs)).toBeCloseTo(640 - 400 / 3, 3)
    expect(Math.max(...ys)).toBeCloseTo(360 + 800 / 3, 3)
  })

  it('is made from the clip alone, as shot, upright on a frame its own size', () => {
    const { history, run, clip } = setup()
    run(setClipProperties([clip().id], { motion: { scale: 40, rotation: 30 }, opacity: 20 }))
    const input = matteInputSequence(history.state.sequence, clip(), { width: 1920, height: 1080 })
    expect(input.settings).toMatchObject({ width: 1920, height: 1080 })
    expect(input.clips).toHaveLength(1)
    expect(input.clips[0]).toMatchObject({ start: s(2), sourceIn: s(1), effects: [], opacity: 100, mask: null, motion: { scale: 100, rotation: 0, positionX: 960 } })
  })
})

describe('AI Matte: in the render plan', () => {
  it('shows its rough shape until the matte is ready, then reads the matte picture', () => {
    const { history, key } = setup()
    const before = videoLayersAt(history.state.sequence, history.state.media, s(5))
    expect(before).toHaveLength(1)
    expect(before[0]!.masks.byId.get(history.state.sequence.masks[0]!.id)![0]!.kind).toBe('ellipse')
    const matte = ready(key()!)
    const after = videoLayersAt(history.state.sequence, history.state.media, s(5))
    expect(after).toHaveLength(2)
    // The matte's frame goes first, placed like its clip, at its frame from the clip's start.
    expect(after[0]).toMatchObject({ item: { id: matte.item.id }, sourceTime: s(3), matteFor: { channel: 0, feather: 0, expansion: 0 } })
    expect(after[0]!.clip.motion).toEqual(after[1]!.clip.motion)
    const shape = after[1]!.masks.byId.get(history.state.sequence.masks[0]!.id)![0]!
    expect(shape).toMatchObject({ kind: 'matte', channel: 0 })
  })

  it('one matte at one Feather is one channel however many effects use it; a second, unready one keeps its rough shape', () => {
    const { history, run, clip, made, key } = setup()
    ready(key()!)
    run(addEffect([clip().id], 'invert', null, ids))
    run(setEffectMask(clip().id, clip().effects[1]!.id, { id: made.maskId, invert: true }))
    // The same rough shape on the same frame is the same matte; this one is drawn round someone else.
    const other = run(addMatte(clip().id, s(4), made.maskId, null, ids))
    run(setShapeValues(made.maskId, other.shapeId, { position: [1500, 540] }, 0))
    const layers = videoLayersAt(history.state.sequence, history.state.media, s(5))
    expect(layers.filter((l) => l.matteFor)).toHaveLength(1)
    expect(layers[1]!.masks.byId.get(made.maskId)!.map((x) => [x.kind, x.channel])).toEqual([['matte', 0], ['ellipse', undefined]])
  })

  it('shows nothing where its clip isn’t', () => {
    const { history, run, key, made, V1 } = setup()
    ready(key()!)
    run(placeMedia({ mediaId: 'm-person', sourceIn: 0, sourceOut: s(4), at: s(8), videoTrackId: V1, audioTrackId: null, mode: 'overwrite' }, ids))
    const other = history.state.sequence.clips.find((c) => c.kind === 'video' && c.start === s(8))!
    run(addEffect([other.id], 'invert', null, ids))
    run(setEffectMask(other.id, history.state.sequence.clips.find((c) => c.id === other.id)!.effects[0]!.id, { id: made.maskId, invert: false }))
    const layers = videoLayersAt(history.state.sequence, history.state.media, s(10))
    expect(layers.some((l) => l.matteFor)).toBe(false)
    expect(layers[0]!.masks.byId.get(made.maskId)![0]).toMatchObject({ kind: 'matte', channel: MAX_FRAME_MATTES })
  })

  it('a different Feather is another channel; render cache keys change when a matte becomes ready', () => {
    const { history, run, made, key } = setup()
    const keysBefore = frameKeys(history.state.sequence, history.state.media, null).keys
    ready(key()!)
    const keysAfter = frameKeys(history.state.sequence, history.state.media, null).keys
    // Frames on the clip change; frames before it don't.
    expect(keysAfter[10]).toBe(keysBefore[10])
    expect(keysAfter[100]).not.toBe(keysBefore[100])
    run(setShapeValues(made.maskId, made.shapeId, { feather: 12 }, 0))
    ready(key()!)
    const layers = videoLayersAt(history.state.sequence, history.state.media, s(5))
    expect(layers[0]!.matteFor).toEqual({ channel: 0, feather: 12, expansion: 0 })
    // Stateful catch-up keeps matte frames (any mask may read them).
    expect(stateLayers(layers).some((l) => l.matteFor)).toBe(true)
  })
})

describe('AI Matte: the CPU reference', () => {
  const frame = { width: 1920, height: 1080 }
  const base: ResolvedShape = { kind: 'matte', mode: 'add', invert: false, opacity: 1, feather: 0, expansion: 0, position: [0, 0], size: [0, 0], rotation: 0, roundness: 0, width: 0, low: 0, high: 1, softness: 0, polygon: null, channel: 1 }
  const picture = (channel: number, x: number) => (channel === 1 ? Math.min(1, x / 1000) : 0)

  it('is the matte picture’s channel there, with opacity, invert and combining like any shape', () => {
    expect(maskAlpha([base], 500, 10, 0, frame, 1, picture)).toBeCloseTo(0.5)
    expect(maskAlpha([{ ...base, opacity: 0.5 }], 1500, 10, 0, frame, 1, picture)).toBeCloseTo(0.5)
    expect(maskAlpha([{ ...base, invert: true }], 250, 10, 0, frame, 1, picture)).toBeCloseTo(0.75)
    expect(maskAlpha([{ ...base, channel: MAX_FRAME_MATTES }], 1500, 10, 0, frame, 1, picture)).toBe(0)
    // Subtracting a rectangle from it.
    const rect: ResolvedShape = { ...base, kind: 'rectangle', mode: 'subtract', position: [1500, 540], size: [400, 1080], channel: undefined }
    expect(maskAlpha([base, rect], 1500, 540, 0, frame, 1, picture)).toBeCloseTo(0, 3)
    expect(maskAlpha([base, rect], 900, 540, 0, frame, 1, picture)).toBeCloseTo(0.9, 3)
  })
})
