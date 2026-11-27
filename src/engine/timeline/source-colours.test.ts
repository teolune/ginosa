import { describe, expect, it } from 'vitest'
import { History } from '../history'
import { importMedia } from '../project/media-commands'
import type { MediaInfo, MediaItem } from '../project/media'
import { createProject } from '../project/model'
import { parseProject, serializeProject } from '../project/serialize'
import { secondsToTicks } from '../time'
import { copyClips, deleteClips, pasteClips, placeMedia, type TimelineCommand } from './edits'
import { addAdjustmentLayer, addEffect, removeEffects } from './effect-edits'
import { colourAt, colourSources, roman, SOURCE_COLOURS, sourceColour, sourceKey } from './source-colours'

const s = secondsToTicks
let counter = 0
const ids = () => `sc-${++counter}`

function media(name: string): MediaItem {
  const info: MediaInfo = {
    container: 'mov',
    durationSeconds: 60,
    bitRate: null,
    video: { codec: 'h264', profile: null, width: 1920, height: 1080, rotation: 0, frameRate: { num: 25, den: 1 }, frameCount: 1500, pixelFormat: 'yuv420p', bitDepth: 8, colour: { primaries: null, transfer: null, matrix: null, range: 'tv' }, hdr: null, variableFrameRate: false, keyframeInterval: 1 },
    audio: null
  }
  return { id: `m-${name}`, name, kind: 'video', path: `/f/${name}`, fingerprint: { size: 1, mtimeMs: 1, sample: name }, info, binId: null, importedAt: '2026-11-01T00:00:00Z', marks: { in: null, out: null }, colour: { input: 'auto', lut: null } }
}

function setup() {
  const history = new History(createProject({ name: 'Colours', createId: ids }))
  history.dispatch(importMedia([media('a')]))
  const [V1, V2] = history.state.sequence.tracks.filter((t) => t.kind === 'video').map((t) => t.id)
  const run = <T extends TimelineCommand>(command: T): T => {
    if (!history.dispatch(command)) throw new Error(`${command.label} changed nothing`)
    return command
  }
  run(placeMedia({ mediaId: 'm-a', sourceIn: 0, sourceOut: s(4), at: 0, videoTrackId: V1!, audioTrackId: null, mode: 'overwrite' }, ids))
  const clip = () => history.state.sequence.clips.find((c) => c.kind === 'video' && !c.adjustment && c.start === 0)!
  const colours = () => history.state.sequence.sourceColours ?? {}
  return { history, run, clip, colours, V1: V1!, V2: V2! }
}

describe('Effect sources’ colours (your list, 27 Nov)', () => {
  it('the list is yours, and comes round again with I, II… once all 11 are taken', () => {
    expect(SOURCE_COLOURS).toEqual(['#F2A7B8', '#F3B1A2', '#F5C6A5', '#F1E2A5', '#BFD5AE', '#B6E0D2', '#B7DFE7', '#B7D4EF', '#C1C7ED', '#D1BCEC', '#E0C1E5'])
    expect(colourAt(0)).toEqual({ colour: '#F2A7B8', numeral: '' })
    expect(colourAt(10)).toEqual({ colour: '#E0C1E5', numeral: '' })
    expect(colourAt(11)).toEqual({ colour: '#F2A7B8', numeral: 'I' })
    expect(colourAt(21)).toEqual({ colour: '#E0C1E5', numeral: 'I' })
    expect(colourAt(22)).toEqual({ colour: '#F2A7B8', numeral: 'II' })
    expect(colourAt(44)).toEqual({ colour: '#F2A7B8', numeral: 'IV' })
    expect([1, 2, 3, 4, 9, 14].map(roman)).toEqual(['I', 'II', 'III', 'IV', 'IX', 'XIV'])
  })

  it('each new source takes the first colour free, and keeps it', () => {
    const { run, clip, colours, V2 } = setup()
    run(addEffect([clip().id], 'invert', null, ids))
    run(addEffect([clip().id], 'mosaic', null, ids))
    const [invert, mosaic] = clip().effects.map((e) => sourceKey(clip().id, e.id))
    expect(colours()).toEqual({ [invert!]: 0, [mosaic!]: 1 })
    // Thirteen adjustment layers: the 12th source on is the first colour again, with I.
    for (let i = 0; i < 13; i++) run(addAdjustmentLayer({ trackId: V2, start: s(4 + i), duration: s(1) }, ids))
    const values = Object.values(colours()).sort((a, b) => a - b)
    expect(values).toEqual(Array.from({ length: 15 }, (_, i) => i))
    const last = colourSources({ tracks: [], clips: [] })
    expect(last).toEqual([])
    // Removing the first effect frees colour 0; the next source made takes it.
    run(removeEffects(clip().id, [clip().effects[0]!.id]))
    expect(Object.values(colours())).not.toContain(0)
    run(addEffect([clip().id], 'invert', null, ids))
    const again = sourceKey(clip().id, clip().effects[1]!.id)
    expect(colours()[again]).toBe(0)
    expect(colours()[mosaic!]).toBe(1)
  })

  it('a pasted copy gets colours of its own; undo brings the old ones back; they’re saved', () => {
    const { history, run, clip, colours } = setup()
    run(addEffect([clip().id], 'invert', null, ids))
    const before = { ...colours() }
    run(pasteClips(copyClips(history.state.sequence, [clip().id]), s(10), 'overwrite', ids))
    const all = Object.values(colours())
    expect(new Set(all).size).toBe(all.length)
    expect(all).toHaveLength(2)
    history.undo()
    expect(colours()).toEqual(before)
    const reread = parseProject(serializeProject(history.state))
    expect(reread.sequence.sourceColours).toEqual(before)
    expect(sourceColour(reread.sequence, Object.keys(before)[0]!)).toEqual({ colour: '#F2A7B8', numeral: '' })
  })

  it('an older project without colours gets them when it’s opened; deleting a clip frees its effects’ colours', () => {
    const { history, run, clip, colours } = setup()
    run(addEffect([clip().id], 'invert', null, ids))
    const text = serializeProject(history.state).replace(/"sourceColours":\s*\{[^}]*\}/, '"sourceColours": {}')
    expect(parseProject(text).sequence.sourceColours).toEqual(colours())
    run(deleteClips([clip().id]))
    expect(colours()).toEqual({})
  })
})
