import { effectById } from '../../effects/registry'
import { defaultParams, sanitiseValue } from '../effects/params'
import type { EffectInstance, EffectManifest, ParamSpec, ParamValue } from '../effects/types'
import { CommandError } from '../project/commands'
import { defaultId, type Clip, type IdFactory, type Sequence } from '../project/model'
import { edgeMask } from './builtin-presets'
import { effectImageSize, newEffectInstance } from './effect-edits'
import { timelineCommand, type TimelineCommand } from './edits'
import { applyLink } from './modulation-edits'
import { channelModulatorIds } from './rack'
import { channelModulator, mainParam, wholeSongEnd, wholeSongLayer } from './rack-links'
import { clipEnd, findTrack } from './timeline'

/**
 * Beat effects (M19, decision 140): an effect with what each hit does to it. Dropped on a Channel
 * Rack channel, it goes on that channel's own adjustment layer over the whole song, resting at
 * `rest`, and every cube of the channel pushes the `moves` by their amounts (scaled by the cube's
 * own amount and the channel's Strength, like every value linked to a channel).
 */
export interface BeatMove {
  /** A setting of the effect, or 'mix'. */
  param: string
  /** How far a full hit pushes it, in the setting's own units; below 0 it goes down. Past the end of its range, it stays at the end for longer. */
  amount: number
}

export interface BeatEffect {
  id: string
  name: string
  description: string
  effectId: string
  /** Settings between hits, where they aren't the effect's defaults ('mix' too). */
  rest: Record<string, ParamValue>
  moves: BeatMove[]
  /** A new Edge mask for it, its width and feather as fractions of the frame's shorter side. */
  edgeMask?: { width: number; feather: number }
}

export const MIX_PARAM = 'mix'

/**
 * How Datamosh hits: it rests with Leak at 100%, showing the real picture, and a hit shuts the leak so the
 * mosh takes over. It goes three times past shut, so the picture stays moshed while the hit falls to a
 * third (165 ms at the usual 150 ms fall), then heals. A longer fall on the channel is a longer mosh.
 */
const MOSH: BeatMove = { param: 'leak', amount: -300 }

/** How Blob Tracking hits: new targets, and Amount three times past full, so the boxes hold before they fade (as MOSH does). */
const BLOBS: BeatMove[] = [{ param: 'amount', amount: 300 }, { param: 'retarget', amount: 100 }]

export const BEAT_EFFECTS: readonly BeatEffect[] = [
  { id: 'flash', name: 'Flash', description: 'The picture jumps 2 stops brighter and falls back.', effectId: 'basic-correction', rest: {}, moves: [{ param: 'exposure', amount: 2 }] },
  { id: 'blackout', name: 'Blackout', description: 'Dips almost to black.', effectId: 'basic-correction', rest: {}, moves: [{ param: 'exposure', amount: -5 }] },
  { id: 'bloom', name: 'Bloom (Datamosh)', description: 'The motion repeats for 8 frames, so pixels smear outwards in a burst, then the picture heals.', effectId: 'datamosh', rest: { bloomFrames: 8, leak: 100 }, moves: [{ param: 'bloomTrigger', amount: 100 }, MOSH] },
  { id: 'smear', name: 'Smear (Datamosh)', description: 'The footage’s own motion drags the picture along, three times as far as it really moved.', effectId: 'datamosh', rest: { leak: 100 }, moves: [{ param: 'strength', amount: 200 }, MOSH] },
  { id: 'edge-smear', name: 'Edge Smear (Datamosh)', description: 'Smear, only around the edges of the frame (it brings an Edge mask).', effectId: 'datamosh', rest: { leak: 100 }, moves: [{ param: 'strength', amount: 200 }, MOSH], edgeMask: { width: 0.2, feather: 0.1 } },
  { id: 'shake', name: 'Shake', description: 'The camera jolts and settles.', effectId: 'shake', rest: { amount: 0, rotation: 0, every: 1, style: 'jerky' }, moves: [{ param: 'amount', amount: 6 }, { param: 'rotation', amount: 2 }] },
  { id: 'strobe-black', name: 'Black Flash', description: 'Cuts to black and back, harder than Blackout.', effectId: 'strobe', rest: { amount: 0, timing: 'always', look: 'black' }, moves: [{ param: 'amount', amount: 100 }] },
  { id: 'strobe-white', name: 'White Flash', description: 'A full white flash.', effectId: 'strobe', rest: { amount: 0, timing: 'always' }, moves: [{ param: 'amount', amount: 100 }] },
  { id: 'glow', name: 'Glow', description: 'Light bursts out of the bright parts.', effectId: 'glow', rest: { amount: 0, threshold: 45 }, moves: [{ param: 'amount', amount: 200 }] },
  { id: 'rgb-split', name: 'RGB Split', description: 'Red and blue tear apart and snap back.', effectId: 'rgb-split', rest: { amount: 0 }, moves: [{ param: 'amount', amount: 3 }] },
  { id: 'pixel-sort', name: 'Pixel Sort', description: 'The picture melts into streaks, which draw back in.', effectId: 'pixel-sort', rest: { streak: 0, low: 12, high: 95 }, moves: [{ param: 'streak', amount: 45 }] },
  { id: 'tape-tear', name: 'Tape Tear (VHS)', description: 'The tape jumps: torn lines, snow and smeared colour.', effectId: 'vhs', rest: { wobble: 0, tracking: 0, bleed: 0, soft: 0, noise: 0, fade: 0 }, moves: [{ param: 'tracking', amount: 100 }, { param: 'wobble', amount: 100 }, { param: 'bleed', amount: 80 }] },
  { id: 'echo', name: 'Echo', description: 'Frozen copies flash up behind the movement.', effectId: 'echo', rest: { amount: 0, every: 3 }, moves: [{ param: 'amount', amount: 100 }] },
  { id: 'blob-boxes', name: 'Blob Boxes', description: 'Tracking boxes snap onto new things on every hit, hold a moment and go.', effectId: 'blob-tracking', rest: { amount: 0 }, moves: BLOBS },
  { id: 'blob-lenses', name: 'Blob Close-ups', description: 'A few boxes flash up on new things, each zoomed in.', effectId: 'blob-tracking', rest: { amount: 0, count: 6, size: 24, inside: 'zoom', zoom: 220, thickness: 3, labels: 'id' }, moves: BLOBS },
  { id: 'mosaic', name: 'Mosaic', description: 'Breaks into blocks 6% of the picture’s height, which shrink away.', effectId: 'mosaic', rest: { cellSize: 0 }, moves: [{ param: 'cellSize', amount: 6 }] },
  { id: 'blur', name: 'Blur', description: 'Goes out of focus and snaps back.', effectId: 'blur', rest: { amount: 0 }, moves: [{ param: 'amount', amount: 30 }] },
  { id: 'whip', name: 'Whip', description: 'A sideways smear, like a fast pan.', effectId: 'blur', rest: { amount: 0, direction: 'horizontal' }, moves: [{ param: 'amount', amount: 60 }] },
  { id: 'punch-in', name: 'Punch In', description: 'The picture jumps 12% closer.', effectId: 'transform', rest: {}, moves: [{ param: 'scale', amount: 12 }] },
  { id: 'tilt', name: 'Tilt', description: 'Knocks the picture 5° round, a little closer so the corners stay covered.', effectId: 'transform', rest: { edges: 'mirror' }, moves: [{ param: 'rotation', amount: 5 }, { param: 'scale', amount: 8 }] },
  { id: 'invert', name: 'Invert', description: 'Flips to a negative and back.', effectId: 'invert', rest: { amount: 0 }, moves: [{ param: 'amount', amount: 100 }] },
  { id: 'grain-burst', name: 'Grain Burst', description: 'Fine grain that thickens by 30%.', effectId: 'grain', rest: { amount: 8, size: 1, softness: 35, colourAmount: 30, blueSize: 120, shadows: 60, highlights: 40 }, moves: [{ param: 'amount', amount: 30 }] },
  { id: 'colour-pop', name: 'Colour Pop', description: 'Colours jump to 180%.', effectId: 'basic-correction', rest: {}, moves: [{ param: 'saturation', amount: 80 }] },
  { id: 'black-white', name: 'Black & White', description: 'The colour drops out and comes back.', effectId: 'basic-correction', rest: {}, moves: [{ param: 'saturation', amount: -100 }] },
  { id: 'hue-turn', name: 'Hue Turn', description: 'Every colour swings a third of the way round the wheel.', effectId: 'basic-correction', rest: {}, moves: [{ param: 'hue', amount: 120 }] },
  { id: 'trails', name: 'Trails', description: 'The picture streams outwards into itself.', effectId: 'feedback', rest: { amount: 0, zoom: 104 }, moves: [{ param: 'amount', amount: 90 }] }
]

/** A setting a beat effect can move (positions aren't: they move along a line, set in Effect Controls). */
function movable(spec: ParamSpec): boolean {
  return (spec.type === 'number' || spec.type === 'angle' || spec.type === 'steps') && spec.modulatable !== false
}

/** The settings of an effect a beat effect can move, with the heading they sit under; Mix last. */
export function beatSettings(manifest: EffectManifest): Array<{ param: string; label: string; group: string | null; unit: string; decimals: number }> {
  return [
    ...manifest.params.filter(movable).map((spec) => ({ param: spec.id, label: spec.label, group: spec.group ?? null, unit: spec.type === 'number' ? (spec.unit ?? '') : spec.type === 'angle' ? '°' : ' steps', decimals: spec.type === 'number' ? (spec.decimals ?? 1) : spec.type === 'angle' ? 1 : 0 })),
    { param: MIX_PARAM, label: 'Mix', group: null, unit: '%', decimals: 1 }
  ]
}

/** Where a setting rests between hits: what the beat effect says, else the effect's default (Mix: 100%). */
export function restValue(manifest: EffectManifest, beat: Pick<BeatEffect, 'rest'>, param: string): number {
  const set = beat.rest[param]
  if (typeof set === 'number') return set
  if (param === MIX_PARAM) return 100
  const spec = manifest.params.find((p) => p.id === param)
  return spec && typeof spec.default === 'number' ? spec.default : 0
}

/**
 * How far a setting can go from where it rests: up to the top of its range and down to the
 * bottom. An angle goes half a turn either way, and a Scale up to 200% (its range runs to 10 000).
 */
export function beatTravel(manifest: EffectManifest, param: string, rest: number): { down: number; up: number } {
  if (param === MIX_PARAM) return { down: rest, up: 100 - rest }
  const spec = manifest.params.find((p) => p.id === param)
  if (spec?.type === 'angle') return { down: 180, up: 180 }
  if (spec?.type === 'steps') return { down: rest, up: spec.steps.length - 1 - rest }
  if (spec?.type !== 'number') return { down: 0, up: 0 }
  const top = spec.max >= 1000 ? Math.max(200, rest) : spec.max
  return { down: rest - spec.min, up: top - rest }
}

/** A move as a percentage of the setting's travel (−100 to 100) turned into its own units, and back. */
export function amountFromPercent(manifest: EffectManifest, param: string, rest: number, percent: number): number {
  const travel = beatTravel(manifest, param, rest)
  const decimals = beatSettings(manifest).find((s) => s.param === param)?.decimals ?? 1
  const raw = (Math.min(100, Math.max(-100, percent)) / 100) * (percent >= 0 ? travel.up : travel.down)
  return Number(raw.toFixed(decimals)) || 0
}

export function percentFromAmount(manifest: EffectManifest, param: string, rest: number, amount: number): number {
  const travel = beatTravel(manifest, param, rest)
  const room = amount >= 0 ? travel.up : travel.down
  return room <= 0 ? 0 : Math.min(100, Math.max(-100, (amount / room) * 100))
}

/**
 * A first go at moving `param` of an effect, for the make-your-own editor: where it should rest so
 * there's nothing to see between hits (where the effect says so), and a move with room to go.
 */
export function startMove(manifest: EffectManifest, param: string): { rest: Record<string, ParamValue>; move: BeatMove } {
  if (param === MIX_PARAM) return { rest: { [MIX_PARAM]: 0 }, move: { param, amount: 100 } }
  const known = manifest.onBeat?.moves.find((m) => m.param === param)
  if (known) {
    const rest = manifest.onBeat!.rest[param]
    return { rest: rest === undefined ? {} : { [param]: rest }, move: { ...known } }
  }
  const rest = restValue(manifest, { rest: {} }, param)
  const travel = beatTravel(manifest, param, rest)
  return { rest: {}, move: { param, amount: amountFromPercent(manifest, param, rest, travel.up > 0 ? 50 : -50) } }
}

/** An effect as a beat effect: how it says it behaves on a beat, else its main value half way up (or down), else Mix from nothing. */
export function beatFromEffect(manifest: EffectManifest): BeatEffect {
  const base = { id: `effect:${manifest.id}`, name: manifest.name, description: manifest.description, effectId: manifest.id }
  if (manifest.onBeat) return { ...base, rest: { ...manifest.onBeat.rest }, moves: manifest.onBeat.moves.map((m) => ({ ...m })) }
  const main = mainParam(manifest)
  if (!main) return { ...base, rest: { [MIX_PARAM]: 0 }, moves: [{ param: MIX_PARAM, amount: 100 }] }
  const rest = restValue(manifest, { rest: {} }, main)
  const travel = beatTravel(manifest, main, rest)
  return { ...base, rest: {}, moves: [{ param: main, amount: amountFromPercent(manifest, main, rest, travel.up >= travel.down ? 50 : -50) }] }
}

/** "Exposure +2 stops, Scale −5%". */
export function describeMoves(beat: BeatEffect): string {
  const manifest = effectById(beat.effectId)
  if (!manifest) return ''
  const settings = beatSettings(manifest)
  return beat.moves
    .map((m) => {
      const s = settings.find((x) => x.param === m.param)
      return `${s?.label ?? m.param} ${m.amount < 0 ? '−' : '+'}${Number(Math.abs(m.amount).toFixed(s?.decimals ?? 1))}${s?.unit ?? ''}`
    })
    .join(', ')
}

/** What's wrong with a beat effect, or null. */
export function beatProblem(beat: BeatEffect): string | null {
  const manifest = effectById(beat.effectId)
  if (!manifest) return `ginosa doesn’t have an effect called “${beat.effectId}”`
  if (beat.moves.length === 0) return 'Choose a setting for the beat to move'
  const settings = beatSettings(manifest)
  for (const move of beat.moves) {
    const setting = settings.find((s) => s.param === move.param)
    if (!setting) return `${manifest.name} has no setting “${move.param}” that a beat can move`
    if (!Number.isFinite(move.amount) || move.amount === 0) return `Say how far ${setting.label} goes up or down`
  }
  if (new Set(beat.moves.map((m) => m.param)).size !== beat.moves.length) return 'Each setting can only be moved once'
  return null
}

/**
 * The adjustment layer that's a channel's own: over the whole song, unlocked, holding only
 * effects this channel moves. Beat effects dropped on the channel stack up there.
 */
export function channelLayer(sequence: Sequence, rowId: string): Clip | null {
  const mine = new Set(channelModulatorIds(sequence, rowId))
  const follows = (effect: EffectInstance) => {
    const links = Object.values(effect.modulation).flat()
    return links.length > 0 && links.every((l) => mine.has(l.modulatorId))
  }
  return (
    sequence.clips.find(
      (c) => c.adjustment && c.start === 0 && c.effects.length > 0 && c.effects.every(follows) && !findTrack(sequence, c.trackId).locked && clipEnd(c) >= wholeSongEnd(sequence, c.id)
    ) ?? null
  )
}

/** Drops a beat effect on a Channel Rack channel (one undo step). `clipId`: the layer it went on. */
export function addBeatEffect(rowId: string, beat: BeatEffect, newId: IdFactory = defaultId): TimelineCommand & { clipId: string | null; effectId: string | null } {
  const command = timelineCommand(`Add ${beat.name}`, (draft, cmd) => {
    const problem = beatProblem(beat)
    if (problem) throw new CommandError(problem)
    const manifest = effectById(beat.effectId)!
    const sequence = draft.sequence
    const { name, modulatorId, row } = channelModulator(sequence, rowId)
    cmd.label = `Add ${beat.name} to ${name}`
    const own = channelLayer(sequence, rowId)
    const clip = own ? sequence.clips.find((c) => c.id === own.id)! : wholeSongLayer(sequence, `${name} effects`, newId)
    const size = effectImageSize(clip, draft.media, sequence)
    const instance = newEffectInstance(manifest, size, newId)
    instance.params = defaultParams(manifest, size)
    for (const [id, value] of Object.entries(beat.rest)) {
      const spec = manifest.params.find((p) => p.id === id)
      if (id === MIX_PARAM) instance.mix = Math.min(100, Math.max(0, Number(value)))
      else if (spec) instance.params[id] = sanitiseValue(spec, value, size)
    }
    if (beat.edgeMask) instance.mask = { id: edgeMask(sequence, beat.edgeMask, newId), invert: false }
    clip.effects.push(instance)
    for (const move of beat.moves) applyLink(clip, { clipId: clip.id, effectId: instance.id, param: move.param }, modulatorId, 0, { mode: 'add', min: [0], max: [move.amount] }, newId)
    command.clipId = clip.id
    command.effectId = instance.id
    const cubes = sequence.rack.sections.some((s) => (s.cubes[rowId]?.length ?? 0) > 0)
    if (!cubes) cmd.notice = `${beat.name} is on ${name}, but ${name} has no cubes yet: add some and it follows them.`
    else if (!row.enabled) cmd.notice = `${beat.name} is on ${name}, but ${name} is turned off: click its light.`
  }) as TimelineCommand & { clipId: string | null; effectId: string | null }
  command.clipId = null
  command.effectId = null
  return command
}
