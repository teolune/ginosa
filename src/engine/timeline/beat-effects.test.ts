import { describe, expect, it } from 'vitest'
import { EFFECTS, effectById } from '../../effects/registry'
import { effectsIn, LIBRARY_CATEGORIES, libraryCategoryOf, parseEffectsMenu } from '../effects/library'
import { effectLooks, matchingLook } from '../effects/effect-presets'
import { cloneEffect, defaultParams, sanitiseValue } from '../effects/params'
import type { EffectPreset } from '../effects/presets'
import { History } from '../history'
import { importMedia } from '../project/media-commands'
import type { MediaInfo, MediaItem } from '../project/media'
import { createProject } from '../project/model'
import { secondsToTicks } from '../time'
import { addBeatEffect, amountFromPercent, BEAT_EFFECTS, beatFromEffect, beatProblem, beatSettings, channelLayer, describeMoves, percentFromAmount, restValue, startMove, type BeatEffect } from './beat-effects'
import { placeMedia, type TimelineCommand } from './edits'
import { addEffect, setEffectValues } from './effect-edits'
import { applyEffectLook } from './effect-looks'
import { setAnimated } from './keyframe-edits'
import { addRackRows, addRackSection, setRackCubes, setRackRow, STARTER_ROWS } from './rack-edits'
import { channelEffects } from './rack-links'
import { sequenceEnd } from './timeline'

let counter = 0
const ids = () => `be-${++counter}`
const s = (n: number) => secondsToTicks(n)
const HD = { width: 1920, height: 1080 }

const info = {
  container: 'mov',
  durationSeconds: 30,
  bitRate: null,
  video: { codec: 'hevc', profile: null, width: 1920, height: 1080, rotation: 0, frameRate: { num: 25, den: 1 }, frameCount: 750, pixelFormat: 'yuv420p', bitDepth: 8, colour: { primaries: null, transfer: null, matrix: null, range: null }, hdr: null, variableFrameRate: false },
  audio: null
} as unknown as MediaInfo
const A: MediaItem = { id: 'm-a', name: 'a', kind: 'video', path: '/f/a', fingerprint: { size: 1, mtimeMs: 1, sample: 'a' }, info, binId: null, importedAt: '2026-12-23T00:00:00Z', marks: { in: null, out: null }, colour: { input: null } } as unknown as MediaItem

function setup() {
  const history = new History(createProject({ name: 'Beat', createId: ids }))
  const run = <T extends TimelineCommand>(command: T): T => {
    if (!history.dispatch(command)) throw new Error(`${command.label} changed nothing`)
    return command
  }
  history.dispatch(importMedia([A]))
  const tracks = history.state.sequence.tracks
  const V1 = tracks.find((t) => t.kind === 'video')!.id
  const A1 = tracks.find((t) => t.kind === 'audio')!.id
  run(placeMedia({ mediaId: A.id, sourceIn: 0, sourceOut: s(12), at: 0, videoTrackId: V1, audioTrackId: A1, mode: 'overwrite' }, ids))
  run(addRackRows(STARTER_ROWS.slice(0, 2), ids))
  const [kick, clap] = history.state.sequence.rack.rows.map((r) => r.id) as [string, string]
  const clip = () => history.state.sequence.clips.find((c) => c.kind === 'video' && !c.adjustment)!
  return { history, run, kick, clap, clip }
}

const beat = (id: string) => BEAT_EFFECTS.find((b) => b.id === id)!

describe('the effects menu (M19, decision 140)', () => {
  it('puts every effect in exactly one category', () => {
    const shown = LIBRARY_CATEGORIES.flatMap((c) => effectsIn(c.id).map((e) => e.id))
    expect([...shown].sort()).toEqual(EFFECTS.map((e) => e.id).sort())
    // No category falls through to the catch-all.
    const known = ['Colour & Light', 'Colour', 'Time', 'Noise & Grain', 'Stylize', 'Distort', 'Glitch', 'Impact', 'Lo-fi']
    expect(EFFECTS.filter((e) => !known.includes(e.category)).map((e) => e.id)).toEqual([])
    expect(libraryCategoryOf(effectById('grain')!)).toBe('texture')
    expect(effectsIn('texture').map((e) => e.name)).toEqual(['Blur', 'Grain', 'Mosaic'])
    expect(effectsIn('impact').map((e) => e.name)).toEqual(['Echo', 'Glow', 'Shake', 'Strobe', 'Transform'])
  })

  it('reads its file back, skipping what’s damaged', () => {
    const mine: BeatEffect = { id: 'mine-1', name: 'Exposure Up', description: '', effectId: 'basic-correction', rest: {}, moves: [{ param: 'exposure', amount: 2.5 }] }
    const later: BeatEffect = { ...mine, id: 'mine-2', effectId: 'from-the-future', moves: [{ param: 'x', amount: 1 }] }
    const raw = JSON.parse(JSON.stringify({ version: 1, favourites: ['effect:grain', 'effect:grain', 7], beats: [mine, later, { ...mine, id: 'broken', moves: [] }, { ...mine, id: 'flash' }, null, 'x'] }))
    expect(parseEffectsMenu(raw)).toEqual({ favourites: ['effect:grain'], beats: [mine, later] })
    expect(parseEffectsMenu(null)).toEqual({ favourites: [], beats: [] })
    expect(parseEffectsMenu({ beats: 3 })).toEqual({ favourites: [], beats: [] })
  })
})

describe('an effect’s own presets (M19, decision 140)', () => {
  it('have settings their effect has, in range, each different from the rest', () => {
    for (const effect of EFFECTS) {
      for (const preset of effect.presets ?? [])
        for (const [id, value] of Object.entries(preset.params)) {
          const spec = effect.params.find((p) => p.id === id)
          expect(spec, `${effect.id} › ${preset.name} › ${id}`).toBeTruthy()
          expect(sanitiseValue(spec!, value, HD), `${effect.id} › ${preset.name} › ${id}`).toEqual(value)
        }
      const looks = effectLooks(effect.id, HD)
      expect(looks[0]!.key).toBe('default')
      expect(new Set(looks.map((l) => JSON.stringify([l.params, l.blendMode]))).size, effect.id).toBe(looks.length)
      expect(new Set(looks.map((l) => l.name)).size).toBe(looks.length)
    }
  })

  it('set every setting in one undo step, and the menu knows which one is on', () => {
    const { history, run, clip } = setup()
    run(addEffect([clip().id], 'grain', null, ids))
    const effect = () => clip().effects[0]!
    const looks = effectLooks('grain', HD)
    expect(matchingLook(effect(), looks)?.name).toBe('Default')
    run(setEffectValues(clip().id, effect().id, { params: { seed: 7 } }))
    expect(matchingLook(effect(), looks)).toBeNull()
    run(applyEffectLook(clip().id, effect().id, looks.find((l) => l.name === 'Super 8')!))
    expect(effect().params).toMatchObject({ amount: 34, size: 2.8, seed: 0 })
    expect(matchingLook(effect(), looks)?.name).toBe('Super 8')
    // Heavy Noise brings its blend mode; going back to another takes it away again.
    run(applyEffectLook(clip().id, effect().id, looks.find((l) => l.name === 'Heavy Noise')!))
    expect(effect().blendMode).toBe('overlay')
    run(applyEffectLook(clip().id, effect().id, looks.find((l) => l.name === '16 mm')!))
    expect(effect().blendMode).toBe('normal')
    history.undo()
    expect(matchingLook(effect(), looks)?.name).toBe('Heavy Noise')
  })

  it('leave keyframed settings alone, and say so', () => {
    const { run, clip } = setup()
    run(addEffect([clip().id], 'grain', null, ids))
    const id = clip().effects[0]!.id
    run(setAnimated({ clipId: clip().id, effectId: id, param: 'amount' }, true, 0, ids))
    const looks = effectLooks('grain', HD)
    const command = run(applyEffectLook(clip().id, id, looks.find((l) => l.name === '16 mm')!))
    expect(command.notice).toBe('Amount kept its keyframes.')
    expect(clip().effects[0]!.params['size']).toBe(1.7)
    expect(clip().effects[0]!.keyframes['amount']).toHaveLength(1)
    expect(matchingLook(clip().effects[0]!, looks)?.name).toBe('16 mm')
  })

  it('include yours made of just that effect, fitted to the clip’s size', () => {
    const transform = effectById('transform')!
    const size = { width: 3840, height: 2160 }
    const instance = { id: 'x', effectId: 'transform', version: transform.version, enabled: true, mix: 60, blendMode: 'screen' as const, params: { ...defaultParams(transform, size), position: [960, 1080] as [number, number] }, keyframes: {}, modulation: {}, mask: null }
    const one: EffectPreset = { id: 'p1', name: 'Left Half', effects: [instance], size, createdAt: '' }
    const two: EffectPreset = { id: 'p2', name: 'Stack', effects: [instance, cloneEffect(instance, 'y')], size, createdAt: '' }
    const looks = effectLooks('transform', HD, [one, two])
    const mine = looks.filter((l) => l.kind === 'user')
    expect(mine.map((l) => l.name)).toEqual(['Left Half'])
    expect(mine[0]).toMatchObject({ key: 'user:p1', mix: 60, blendMode: 'screen', params: { position: [480, 540] } })
    expect(effectLooks('grain', HD, [one]).some((l) => l.kind === 'user')).toBe(false)
  })
})

describe('beat effects (M19, decision 140)', () => {
  it('come ready to use: every setting exists, stays in range at a full hit, and really moves', () => {
    expect(new Set(BEAT_EFFECTS.map((b) => b.id)).size).toBe(BEAT_EFFECTS.length)
    for (const b of [...BEAT_EFFECTS, ...EFFECTS.map(beatFromEffect)]) {
      expect(beatProblem(b), b.name).toBeNull()
      const manifest = effectById(b.effectId)!
      for (const [id, value] of Object.entries(b.rest)) {
        if (id === 'mix') continue
        const spec = manifest.params.find((p) => p.id === id)
        expect(spec, `${b.name} › ${id}`).toBeTruthy()
        expect(sanitiseValue(spec!, value, HD), `${b.name} › ${id}`).toEqual(value)
      }
      for (const move of b.moves) {
        // Datamosh's leak goes past shut on purpose, so the mosh holds before it heals.
        if (b.effectId === 'datamosh' && move.param === 'leak') {
          expect(restValue(manifest, b, 'leak'), b.name).toBe(100)
          expect(move.amount).toBe(-300)
          continue
        }
        // Blob Tracking's boxes stay up for a moment the same way.
        if (b.effectId === 'blob-tracking' && move.param === 'amount') {
          expect(restValue(manifest, b, 'amount'), b.name).toBe(0)
          expect(move.amount).toBe(300)
          continue
        }
        const spec = manifest.params.find((p) => p.id === move.param)
        const full = restValue(manifest, b, move.param) + move.amount
        const [lo, hi] = move.param === 'mix' ? [0, 100] : spec?.type === 'number' ? [spec.min, spec.max] : spec?.type === 'steps' ? [0, spec.steps.length - 1] : [-360, 360]
        expect(full, `${b.name} › ${move.param}`).toBeGreaterThanOrEqual(lo)
        expect(full, `${b.name} › ${move.param}`).toBeLessThanOrEqual(hi)
      }
    }
  })

  it('an effect with nothing to turn up comes and goes with its Mix', () => {
    expect(beatFromEffect(effectById('curves')!)).toMatchObject({ rest: { mix: 0 }, moves: [{ param: 'mix', amount: 100 }] })
    expect(beatFromEffect(effectById('datamosh')!).moves.map((m) => m.param)).toEqual(['bloomTrigger', 'leak'])
    // Swapping what Datamosh's first setting is, in the editor, still leaves the leak to bring the picture back.
    expect(startMove(effectById('blur')!, 'amount')).toEqual({ rest: { amount: 0 }, move: { param: 'amount', amount: 30 } })
    expect(startMove(effectById('blur')!, 'mix')).toEqual({ rest: { mix: 0 }, move: { param: 'mix', amount: 100 } })
    expect(startMove(effectById('basic-correction')!, 'contrast')).toEqual({ rest: {}, move: { param: 'contrast', amount: 50 } })
    expect(beatFromEffect(effectById('blur')!)).toMatchObject({ rest: { amount: 0 }, moves: [{ param: 'amount', amount: 30 }] })
  })

  it('“exposure up 50%” is half way from where it rests to the top, and back', () => {
    const light = effectById('basic-correction')!
    expect(amountFromPercent(light, 'exposure', 0, 50)).toBe(2.5)
    expect(amountFromPercent(light, 'exposure', 0, -100)).toBe(-5)
    expect(amountFromPercent(light, 'saturation', 100, 50)).toBe(50)
    expect(percentFromAmount(light, 'exposure', 0, 2.5)).toBe(50)
    // Scale's range runs to 10 000%, but up 50% should mean 150%.
    expect(amountFromPercent(effectById('transform')!, 'scale', 100, 50)).toBe(50)
    expect(amountFromPercent(effectById('transform')!, 'rotation', 0, 50)).toBe(90)
    // Invert rests at 100% as it comes: there's no room above.
    expect(amountFromPercent(effectById('invert')!, 'amount', 100, 50)).toBe(0)
    expect(percentFromAmount(effectById('invert')!, 'amount', 100, 20)).toBe(0)
    for (const effect of EFFECTS)
      for (const setting of beatSettings(effect)) {
        const rest = restValue(effect, { rest: {} }, setting.param)
        const amount = amountFromPercent(effect, setting.param, rest, -40)
        if (amount === 0) continue
        const [step] = [10 ** -setting.decimals]
        expect(Math.abs(amountFromPercent(effect, setting.param, rest, percentFromAmount(effect, setting.param, rest, amount)) - amount)).toBeLessThanOrEqual(step)
      }
    expect(describeMoves(beat('flash'))).toBe('Exposure +2 stops')
    expect(describeMoves(beat('tilt'))).toBe('Rotation +5°, Scale +8%')
    expect(describeMoves(beat('blackout'))).toBe('Exposure −5 stops')
  })

  it('dropped on a channel, goes on its own layer over the whole song, following the channel', () => {
    const { history, run, kick, clap } = setup()
    const section = run(addRackSection(null, 4, ids)).sectionId
    run(setRackCubes(section, kick, [0, 4, 8], true))
    const flash = run(addBeatEffect(kick, beat('flash'), ids))
    expect(flash.label).toBe('Add Flash to Kick')
    expect(flash.notice).toBeUndefined()
    const sequence = () => history.state.sequence
    const layer = sequence().clips.find((c) => c.id === flash.clipId)!
    expect(layer).toMatchObject({ adjustment: true, start: 0, name: 'Kick effects' })
    expect(layer.duration).toBe(sequenceEnd({ ...sequence(), clips: sequence().clips.filter((c) => c.id !== layer.id) }))
    const kickModulator = sequence().rack.rows.find((r) => r.id === kick)!.modulatorId
    expect(layer.effects[0]!.modulation['exposure']).toMatchObject([{ modulatorId: kickModulator, mode: 'add', min: [0], max: [2], amount: 100 }])
    // A second one stacks on the same layer; another channel gets its own.
    const mosaic = run(addBeatEffect(kick, beat('mosaic'), ids))
    expect(mosaic.clipId).toBe(flash.clipId)
    expect(sequence().clips.find((c) => c.id === layer.id)!.effects.map((e) => [e.effectId, e.params['cellSize']])).toEqual([['basic-correction', undefined], ['mosaic', 0]])
    const clapped = run(addBeatEffect(clap, beat('invert'), ids))
    expect(clapped.clipId).not.toBe(flash.clipId)
    expect(clapped.notice).toBe('Invert is on Clap, but Clap has no cubes yet: add some and it follows them.')
    expect(channelEffects(sequence(), kick).map((g) => [g.name, g.values.map((v) => v.label)])).toEqual([['Basic Correction', ['Exposure']], ['Mosaic', ['Cell Size']]])
    // One undo step each.
    history.undo()
    history.undo()
    expect(sequence().clips.find((c) => c.id === layer.id)!.effects).toHaveLength(1)
    history.undo()
    expect(sequence().clips.some((c) => c.id === layer.id)).toBe(false)
  })

  it('doesn’t join a layer you’ve put something else on, or one that no longer covers the song', () => {
    const { history, run, kick } = setup()
    const first = run(addBeatEffect(kick, beat('flash'), ids))
    run(addEffect([first.clipId!], 'grain', null, ids))
    expect(channelLayer(history.state.sequence, kick)).toBeNull()
    const second = run(addBeatEffect(kick, beat('blur'), ids))
    expect(second.clipId).not.toBe(first.clipId)
    const tracks = history.state.sequence.tracks
    run(placeMedia({ mediaId: A.id, sourceIn: 0, sourceOut: s(12), at: s(12), videoTrackId: tracks.find((t) => t.kind === 'video')!.id, audioTrackId: tracks.find((t) => t.kind === 'audio')!.id, mode: 'overwrite' }, ids))
    expect(channelLayer(history.state.sequence, kick)).toBeNull()
    expect(run(addBeatEffect(kick, beat('blur'), ids)).clipId).not.toBe(second.clipId)
  })

  it('brings its mask and resting Mix, says when the channel is off, and refuses a broken one', () => {
    const { history, run, kick } = setup()
    const section = run(addRackSection(null, 4, ids)).sectionId
    run(setRackCubes(section, kick, [0], true))
    run(setRackRow(kick, { enabled: false }))
    const edge = run(addBeatEffect(kick, beat('edge-smear'), ids))
    expect(edge.notice).toMatch(/turned off/)
    const layer = () => history.state.sequence.clips.find((c) => c.id === edge.clipId)!
    expect(history.state.sequence.masks).toHaveLength(1)
    expect(layer().effects[0]!.mask).toEqual({ id: history.state.sequence.masks[0]!.id, invert: false })
    run(addBeatEffect(kick, beatFromEffect(effectById('curves')!), ids))
    expect(layer().effects[1]).toMatchObject({ mix: 0, modulation: { mix: [{ max: [100] }] } })
    const none: BeatEffect = { ...beat('flash'), moves: [] }
    expect(() => history.dispatch(addBeatEffect(kick, none, ids))).toThrow(/Choose a setting/)
    expect(() => history.dispatch(addBeatEffect(kick, { ...none, moves: [{ param: 'exposure', amount: 0 }] }, ids))).toThrow(/how far Exposure/)
    expect(() => history.dispatch(addBeatEffect('gone', beat('flash'), ids))).toThrow(/channel is gone/)
  })
})
