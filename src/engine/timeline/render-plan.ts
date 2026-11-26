import type { MediaItem } from '../project/media'
import type { Clip, Sequence } from '../project/model'
import type { Ticks } from '../time'
import { evaluate } from '../keyframes/keyframes'
import { resolveClip } from '../keyframes/properties'
import type { ModulationContext } from '../modulation/types'
import { resolveMasks, type FrameSize, type ResolvedShape } from '../masks/masks'
import { hasStatefulEffect, motionTrackOf, stateFrame, stateKey } from './temporal'
import { beatAt } from '../audio/beat-grid'
import { tempoGrid } from '../audio/tempo-map'
import { DEFAULT_GRID } from '../modulation/curve'
import type { EffectClock } from '../effects/types'
import { effectById } from '../../effects/registry'
import { holdAt, holdFromCut, posterizeGrid, posterizeSettings } from './posterize'
import { clipEnd, clipsOnTrack, frameTicks, mediaLength, sourceTimeAt, tracksOf } from './timeline'
import { bakeSourceClip, isBaked, withBakes, type BakedEffect } from '../datamosh/bakes'
import { defaultMotion } from './motion'
import { matteClip, matteCovers, matteKey, matteSourceClip, matteStore } from '../matting/mattes'

export { sourceTimeAt }

/**
 * What plays at a given moment: the video layers to composite (bottom first) and the
 * audio to mix. Pure, so playback, the still preview and export (M5) all agree.
 */

export interface VideoLayer {
  /** The clip as it is at this moment: animated values are worked out from their keyframes. */
  clip: Clip
  /** The clip's media; null for an adjustment layer. */
  item: MediaItem | null
  /** Time in the media file to show, in ticks (0 for adjustment layers). */
  sourceTime: Ticks
  /** Transition weight (0–1), multiplied into the clip's opacity. */
  weight: number
  /** The masks this moment's layers use, worked out once for the frame (shared by every layer). */
  masks: FrameMasks
  /** Clips with stateful effects (M9): frames since their state's reset, and what that state depends on. */
  temporal: LayerTemporal | null
  /** Where this moment is in frames and beats (M11), for effects that change with it (the same for every layer). */
  clock: EffectClock
  /**
   * Posterize Time (M12) holding this layer: its first `effects` effects (those above Posterize
   * Time) were worked out at the held moment, so they read that moment's clock.
   */
  held?: { effects: number; clock: EffectClock } | null
  /**
   * A held picture's next one (Posterize Time): the media time the next update will show, so
   * playback can decode up to it during the hold and have it ready on the beat (W2.3).
   */
  prefetch?: Ticks
  /**
   * Motion transfer (M14): this layer isn't drawn; it's a clip on another effect's motion
   * source track (the key says whose: `<clip id>:<effect id>`), as shot: its Motion and
   * transition weight, without its effects, mask, opacity or blend mode. It comes just before
   * the layer whose effect reads it.
   */
  motionFor?: string
  /** This layer's effects that take motion from another track: effect id → their source layers' key. */
  motion?: Readonly<Record<string, string>>
  /**
   * AI Matte (M17): this layer isn't drawn; it's a ready matte's frame, placed where its clip
   * is, going into `channel` of the frame's matte picture with its shape's Feather and Expansion
   * (frame pixels). Matte layers come first (every mask can read them).
   */
  matteFor?: MatteUse
}

/** Where a matte's frame goes in the frame's matte picture, and how it's softened or grown. */
export interface MatteUse {
  channel: number
  feather: number
  expansion: number
}

/** The most mattes one frame's masks can read at once (the channels of its matte picture); others show their rough shapes. */
export const MAX_FRAME_MATTES = 4

/** The clock at a sequence time: its frame number, and its place on the beat grid (120 BPM from 0 without one). */
export function clockAt(sequence: Sequence, time: Ticks): EffectClock {
  const frame = frameTicks(sequence)
  // On the tempo map (W2.3): a frame's beats are those around this moment.
  const grid = tempoGrid(sequence) ?? DEFAULT_GRID
  const beat = beatAt(grid, time)
  return { frame: Math.round(time / frame), beat, beatsPerFrame: beatAt(grid, time + frame) - beat, beatsPerBar: grid.beatsPerBar }
}

export interface LayerTemporal {
  /** Frames since the reset (0 on the first frame the clip is seen). */
  frame: number
  /** When the reset is (sequence time). */
  resetAt: Ticks
  /** Changes whenever anything the state depends on changes: `base` and `modulation` together. */
  key: string
  /** Everything but the modulation curves (stateKey). */
  base?: string
  /** The modulation curves' id: when only this changes, states from before the curves' first change still hold. */
  modulation?: string
  /** Frames since the latest cut beneath an adjustment layer, or since the reset on a clip (M14). */
  sinceCut: number
}

/** Masks at one moment, by id, with the frame size they're drawn on. */
export interface FrameMasks {
  frame: FrameSize
  byId: ReadonlyMap<string, ResolvedShape[]>
  /** The moment (sequence time) they're worked out for. */
  time?: Ticks
}

/** A transition's length, kept within the clips it joins. */
function transitionLength(duration: Ticks, ...clips: Clip[]): Ticks {
  return Math.max(1, Math.min(duration, ...clips.map((c) => c.duration)))
}

/** The layers one track contributes at `time`, with cross-dissolves and fades worked out. */
function trackLayers(sequence: Sequence, trackId: string, time: Ticks): Array<{ clip: Clip; weight: number }> {
  const clips = clipsOnTrack(sequence, trackId)
  const index = clips.findIndex((c) => c.start <= time && clipEnd(c) > time)
  const current = clips[index]
  // A cross-dissolve into the next clip starts before the cut.
  const next = index >= 0 ? clips[index + 1] : clips.find((c) => c.start > time)
  const nextTouches = current && next && next.start === clipEnd(current)
  if (current && next && nextTouches && next.transitionIn) {
    const length = transitionLength(next.transitionIn.duration, current, next)
    const from = next.start - length / 2
    if (time >= from) return [{ clip: current, weight: 1 }, { clip: next, weight: (time - from) / length }]
  }
  if (!current) return []
  const previous = clips[index - 1]
  const prevTouches = previous && clipEnd(previous) === current.start
  if (current.transitionIn && previous && prevTouches) {
    const length = transitionLength(current.transitionIn.duration, current, previous)
    const until = current.start + length / 2
    if (time < until) return [{ clip: previous, weight: 1 }, { clip: current, weight: (time - (current.start - length / 2)) / length }]
  }
  let weight = 1
  if (current.transitionIn && !prevTouches) {
    const length = transitionLength(current.transitionIn.duration, current)
    if (time < current.start + length) weight *= (time - current.start) / length
  }
  if (current.transitionOut && !nextTouches) {
    const length = transitionLength(current.transitionOut.duration, current)
    if (time >= clipEnd(current) - length) weight *= (clipEnd(current) - time) / length
  }
  return [{ clip: current, weight }]
}

export interface TransitionSpan {
  /** The clip the transition belongs to, and which end. */
  clip: Clip
  end: 'in' | 'out'
  from: Ticks
  to: Ticks
  /** A dissolve between two clips (centred on the cut), rather than a fade at a free end. */
  between: boolean
}

/** Where each transition on a track sits, as the render plan plays it (for drawing and editing). */
export function transitionSpans(sequence: Sequence, trackId: string): TransitionSpan[] {
  const clips = clipsOnTrack(sequence, trackId)
  const spans: TransitionSpan[] = []
  clips.forEach((clip, i) => {
    const previous = clips[i - 1]
    const next = clips[i + 1]
    const prevTouches = previous !== undefined && clipEnd(previous) === clip.start
    const nextTouches = next !== undefined && next.start === clipEnd(clip)
    if (clip.transitionIn) {
      if (prevTouches) {
        const length = transitionLength(clip.transitionIn.duration, clip, previous)
        spans.push({ clip, end: 'in', from: clip.start - length / 2, to: clip.start + length / 2, between: true })
      } else spans.push({ clip, end: 'in', from: clip.start, to: clip.start + transitionLength(clip.transitionIn.duration, clip), between: false })
    }
    if (clip.transitionOut && !nextTouches) spans.push({ clip, end: 'out', from: clipEnd(clip) - transitionLength(clip.transitionOut.duration, clip), to: clipEnd(clip), between: false })
  })
  return spans
}

/** When a clip first appears: its start, or earlier when a cross-dissolve leads into it. */
export function visibleFrom(sequence: Sequence, clip: Clip): Ticks {
  if (!clip.transitionIn) return clip.start
  const previous = clipsOnTrack(sequence, clip.trackId).find((c) => c.id !== clip.id && clipEnd(c) === clip.start)
  if (!previous) return clip.start
  return clip.start - transitionLength(clip.transitionIn.duration, clip, previous) / 2
}

/**
 * Visible video layers at `time`, V1 first. Hidden tracks are skipped; if any are soloed,
 * only those count. With `modulation`, modulated values are worked out too.
 */
export function videoLayersAt(sequence: Sequence, media: MediaItem[], time: Ticks, modulation: ModulationContext | null = null): VideoLayer[] {
  return withMattes(sequence, media, layersAt(sequence, media, time, modulation, tracksOf(sequence, 'video').length), modulation)
}

const round2 = (v: number) => Math.round(v * 100) / 100

/**
 * AI Mattes (M17): each one the layers' masks use whose matte is ready becomes kind 'matte', on
 * a channel of the frame's matte picture, and its frame goes in first as a matte layer (one per
 * matte, moment, Feather and Expansion, up to MAX_FRAME_MATTES). Outside its clip a ready matte
 * is empty (the person isn't there); one that isn't ready yet keeps its rough shape.
 */
function withMattes(sequence: Sequence, media: MediaItem[], layers: VideoLayer[], modulation: ModulationContext | null): VideoLayer[] {
  if (!sequence.masks.some((m) => m.shapes.some((s) => s.kind === 'matte'))) return layers
  const frame = frameTicks(sequence)
  const channels = new Map<string, number>()
  const mattes: VideoLayer[] = []
  const seen = new Set<FrameMasks>()
  for (const layer of layers) {
    const masks = layer.masks
    if (seen.has(masks)) continue
    seen.add(masks)
    const time = masks.time ?? 0
    for (const [id, shapes] of masks.byId) {
      if (!shapes.some((s) => s.matte)) continue
      const stored = sequence.masks.find((m) => m.id === id)
      const out = shapes.map((s): ResolvedShape => {
        const shape = s.matte && stored?.shapes.find((x) => x.id === s.matte!.shapeId)
        if (!shape) return s
        const key = matteKey(sequence, media, shape)
        const ready = key ? matteStore.get(key) : null
        const clip = matteClip(sequence, shape)
        if (!ready || !clip) return s
        if (!matteCovers(clip, time)) return { ...s, kind: 'matte', channel: MAX_FRAME_MATTES, polygon: null, matteFrame: `${ready.key}:none` }
        const index = Math.round((time - clip.start) / frame)
        const use = `${ready.key}:${index}:${round2(s.feather)}:${round2(s.expansion)}`
        let channel = channels.get(use)
        if (channel === undefined) {
          // More than the matte picture holds: this one shows its rough shape.
          if (channels.size >= MAX_FRAME_MATTES) return s
          channel = channels.size
          channels.set(use, channel)
          const shot = { ...matteSourceClip(clip, ready, frame), motion: resolveClip(clip, time, modulation).motion }
          mattes.push({ clip: shot, item: ready.item, sourceTime: sourceTimeAt(shot, time, frame, mediaLength(ready.item)), weight: 1, masks, temporal: null, clock: layer.clock, matteFor: { channel, feather: s.feather, expansion: s.expansion } })
        }
        return { ...s, kind: 'matte', channel, polygon: null, matteFrame: use }
      })
      ;(masks.byId as Map<string, ResolvedShape[]>).set(id, out)
    }
  }
  return mattes.length ? [...mattes, ...layers] : layers
}

/** The first switched-on effect that holds time (Posterize Time) in a clip's stack, or -1. */
function holdingEffect(clip: Clip): number {
  return clip.effects.findIndex((e) => e.enabled && effectById(e.effectId)?.holdsTime === true)
}

/** The latest clip edge (in frames) on these tracks after `from` and up to `to`, or null. */
function latestCut(sequence: Sequence, trackIds: string[], from: number, to: number, frame: Ticks): number | null {
  let cut: number | null = null
  for (const clip of sequence.clips) {
    if (!trackIds.includes(clip.trackId)) continue
    for (const edge of [Math.round(clip.start / frame), Math.round(clipEnd(clip) / frame)]) if (edge > from && edge <= to && (cut === null || edge > cut)) cut = edge
  }
  return cut
}

/** The layers of the first `trackLimit` video tracks at `time` (Posterize Time on an adjustment layer asks for those beneath it at the held moment). */
function layersAt(sequence: Sequence, media: MediaItem[], time: Ticks, modulation: ModulationContext | null, trackLimit: number): VideoLayer[] {
  const tracks = tracksOf(sequence, 'video')
  const soloed = tracks.some((t) => t.solo)
  const frame = frameTicks(sequence)
  let layers: VideoLayer[] = []
  const masks: { frame: FrameSize; byId: Map<string, ResolvedShape[]>; time: Ticks } = { frame: { width: sequence.settings.width, height: sequence.settings.height }, byId: new Map(), time }
  const clock = clockAt(sequence, time)
  for (const [index, track] of tracks.slice(0, trackLimit).entries()) {
    if (!track.visible || (soloed && !track.solo)) continue
    for (const { clip: stored, weight } of trackLayers(sequence, track.id, time)) {
      // Datamosh Bake (M15): a baked effect shows its bake once it's ready, its live look until then.
      let baked: BakedEffect[] = []
      const resolve = (at: Ticks) => {
        const result = withBakes(sequence, media, modulation, stored, resolveClip(stored, at, modulation))
        if (at === time) baked = result.baked
        return result.clip
      }
      let clip = resolve(time)
      // Posterize Time (M12): the picture (and the effects above it) from the held moment.
      let shown = time
      let held: VideoLayer['held'] = null
      let nextSample: Ticks | null = null
      const p = holdingEffect(clip)
      if (p >= 0) {
        const settings = posterizeSettings(clip.effects[p]!.params)
        const f = Math.round(time / frame)
        let hold = holdAt(settings, posterizeGrid(settings, tempoGrid(sequence)), frame, f)
        if (hold && clip.adjustment && settings.cuts === 'switch') {
          const cut = latestCut(sequence, tracks.slice(0, index).map((t) => t.id), hold.start, f, frame)
          if (cut !== null) hold = holdFromCut(settings, hold, cut)
        }
        if (hold) {
          let sample = hold.sample * frame
          // A clip starts on its own first frame, and ends on its last; an adjustment layer
          // never samples past its own end (it may sample before its start: the old shot).
          if (!clip.adjustment) sample = Math.min(Math.max(sample, visibleFrom(sequence, stored)), clipEnd(stored) - frame)
          else sample = Math.min(sample, clipEnd(stored) - frame)
          if (sample !== time) {
            shown = sample
            const then = resolve(sample)
            clip = { ...clip, effects: [...then.effects.slice(0, p), ...clip.effects.slice(p)] }
            held = { effects: p, clock: clockAt(sequence, sample) }
            if (clip.adjustment) {
              // The pictures beneath, held; and where each will be at the next update.
              const next = hold.end * frame
              layers = layersAt(sequence, media, sample, modulation, index).map((l) =>
                l.item && l.item.kind !== 'image' && next >= l.clip.start && next < clipEnd(l.clip) ? { ...l, prefetch: sourceTimeAt(l.clip, next, frame, mediaLength(l.item)) } : l
              )
            } else nextSample = Math.min(hold.end * frame, clipEnd(stored) - frame)
          }
        }
      }
      let temporal: LayerTemporal | null = null
      if (hasStatefulEffect(clip)) {
        const resetAt = visibleFrom(sequence, stored)
        const since = stateFrame(time, resetAt, frame)
        const f = Math.round(time / frame)
        const cut = clip.adjustment ? latestCut(sequence, tracks.slice(0, index).map((t) => t.id), Math.round(resetAt / frame), f, frame) : null
        const base = stateKey(sequence, media, stored, resetAt)
        const curves = modulation?.id ?? 'none'
        temporal = { frame: since, resetAt, key: `${base}:${curves}`, base, modulation: curves, sinceCut: cut === null ? since : f - cut }
      }
      // An invisible layer is skipped, unless its effects keep state (that state must still run).
      if ((clip.opacity <= 0 || weight <= 0) && !temporal) continue
      // Motion transfer (M14): the clips on each motion source track, read even while the track
      // is hidden, go in just before this layer (only its effect sees them).
      const sources: VideoLayer[] = []
      let motion: Record<string, string> | undefined
      for (const effect of clip.effects) {
        const source = motionTrackOf(sequence, effect)
        // A baked effect's motion source went into its bake; it reads only the bake's frames.
        if (!source || isBaked(effect)) continue
        const key = `${clip.id}:${effect.id}`
        ;(motion ??= {})[effect.id] = key
        for (const { clip: other, weight: w } of trackLayers(sequence, source, time)) {
          const otherItem = other.adjustment ? undefined : media.find((m) => m.id === other.mediaId)
          if (!otherItem || w <= 0) continue
          const shot = resolveClip(other, time, modulation)
          sources.push({ clip: { ...shot, effects: [], mask: null, opacity: 100, blendMode: 'normal' }, item: otherItem, sourceTime: sourceTimeAt(shot, time, frame, mediaLength(otherItem)), weight: Math.min(1, w), masks, temporal: null, clock, motionFor: key })
        }
      }
      // A ready bake's frames go in the same way, read by its effect alone (M15).
      for (const { effect, bake, span } of baked) {
        const key = `${clip.id}:${effect.id}`
        ;(motion ??= {})[effect.id] = key
        const shot = bakeSourceClip(clip, bake, span, frame, defaultMotion(bake.item, sequence.settings))
        sources.push({ clip: shot, item: bake.item, sourceTime: sourceTimeAt(shot, time, frame, mediaLength(bake.item)), weight: 1, masks, temporal: null, clock, motionFor: key })
      }
      if (clip.adjustment) {
        // An adjustment layer with nothing switched on changes nothing.
        if (clip.effects.some((e) => e.enabled)) layers.push(...sources, { clip, item: null, sourceTime: 0, weight: Math.min(1, weight), masks, temporal, clock, held, motion })
        continue
      }
      const item = media.find((m) => m.id === clip.mediaId)
      if (!item) continue
      const prefetch = nextSample !== null && item.kind !== 'image' ? { prefetch: sourceTimeAt(clip, nextSample, frame, mediaLength(item)) } : {}
      layers.push(...sources, { clip, item, sourceTime: sourceTimeAt(clip, shown, frame, mediaLength(item)), weight: Math.min(1, weight), masks, temporal, clock, held, motion, ...prefetch })
    }
  }
  if (sequence.masks.length > 0) {
    const used = layers.flatMap((l) => [l.clip.mask?.id, ...l.clip.effects.map((e) => (e.enabled ? e.mask?.id : undefined))]).filter((id): id is string => id !== undefined)
    for (const [id, shapes] of resolveMasks(sequence.masks, used, time, modulation)) if (!masks.byId.has(id)) masks.byId.set(id, shapes)
  }
  return layers
}

export interface AudioSegment {
  clip: Clip
  item: MediaItem
  /** Linear gain from the clip's volume (dB); with Volume keyframes, see `gainAt`. */
  gain: number
}

/** Volume keyframes are sampled this often (then joined by straight lines, as Web Audio plays a value curve). */
export const GAIN_CURVE_STEP_SECONDS = 0.001

/** A clip's linear gain at sequence time `time`, from its Volume (keyframed, modulated, or neither). */
export function gainAt(clip: Clip, time: Ticks, modulation: ModulationContext | null = null): number {
  if (modulation && clip.modulation['volume']?.length) return dbToGain(resolveClip(clip, time, modulation).volume)
  const track = clip.keyframes['volume']
  return dbToGain(track?.length ? Number(evaluate(track, time - clip.start, clip.volume)) : clip.volume)
}

export function dbToGain(db: number): number {
  return db <= -96 ? 0 : Math.pow(10, db / 20)
}

/**
 * Whether playback can carry on through an edit from `a` to `b` without starting again: every
 * sound is untouched (its clips the same), and every picture comes from the same media at the
 * same times, so the decoders already running still fit. Effects and their values, Motion,
 * masks, the Channel Rack, modulators, markers and tracks' switches can all differ: the
 * picture reads them every frame, and the sound takes mute, solo and new curves as they come.
 */
export function playsTheSame(a: Sequence, b: Sequence): boolean {
  if (a.settings !== b.settings) return false
  if (a.clips === b.clips) return true
  if (a.clips.length !== b.clips.length) return false
  const before = new Map(a.clips.map((c) => [c.id, c]))
  for (const clip of b.clips) {
    const old = before.get(clip.id)
    if (!old) return false
    if (old === clip) continue
    if (clip.kind === 'audio' || old.kind === 'audio') return false
    const timing = (c: Clip) => [c.trackId, c.mediaId, c.start, c.duration, c.sourceIn, c.speed, c.reverse, c.adjustment, c.keyframes['speed']]
    const [x, y] = [timing(old), timing(clip)]
    if (x.some((v, i) => v !== y[i])) return false
  }
  return true
}

/** Whether an audio track is heard: not muted, and soloed if any audio track is. */
export function audibleTracks(sequence: Sequence): Set<string> {
  const tracks = tracksOf(sequence, 'audio')
  const soloed = tracks.some((t) => t.solo)
  return new Set(tracks.filter((t) => !t.muted && (!soloed || t.solo)).map((t) => t.id))
}

/**
 * Audio clips overlapping [from, to) on audible tracks; or, with `only`, exactly those
 * clips whether their tracks are muted or not (an analysis source, e.g. a sidechain).
 */
export function audioSegments(sequence: Sequence, media: MediaItem[], from: Ticks, to: Ticks, only: ReadonlySet<string> | null = null): AudioSegment[] {
  const audible = audibleTracks(sequence)
  const segments: AudioSegment[] = []
  for (const clip of sequence.clips) {
    if (clip.kind !== 'audio' || (only ? !only.has(clip.id) : !audible.has(clip.trackId))) continue
    if (clipEnd(clip) <= from || clip.start >= to) continue
    const item = media.find((m) => m.id === clip.mediaId)
    // Reversed and frame-hold audio is silent (Premiere plays reversed audio; that's planned).
    if (!item || !item.info.audio || clip.reverse || clip.speed === 0) continue
    segments.push({ clip, item, gain: dbToGain(clip.volume) })
  }
  return segments.sort((a, b) => a.clip.start - b.clip.start)
}
