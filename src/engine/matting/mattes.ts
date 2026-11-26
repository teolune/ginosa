import { hashText } from '../audio/sources'
import { resolveClip } from '../keyframes/properties'
import { resolveShape } from '../masks/masks'
import type { MaskShape, MatteQuality, MatteSettings } from '../masks/types'
import type { MediaItem } from '../project/media'
import type { Clip, Sequence } from '../project/model'
import type { Ticks } from '../time'
import { applyAffine, inverseMotion, sourceSize } from '../timeline/motion'
import { clipEnd, frameTicks } from '../timeline/timeline'

/**
 * AI mattes (M17, decision 136): what each depends on (its key), its span and working size,
 * its rough shape in the clip's own pixels (what SAM 2.1 outlines), the picture it's made from,
 * and the ones that are ready. A matte is the clip's own picture's matte, one frame per frame
 * of the clip, so it's drawn wherever the clip is (its Motion), and stays right when the clip
 * moves or scales; trimming the clip or changing its media makes a new one.
 */

export const MATTE_VERSION = 1

/** Each quality's working size: the matte's shortest side (never more than the clip's own). Measured on the M5: 8.7, 4.4 and 1.2 frames a second. */
export const MATTE_SIZES: Record<MatteQuality, number> = { fast: 540, standard: 720, best: 1080 }

export const MATTE_QUALITY_LABELS: Record<MatteQuality, string> = { fast: 'Fast (540p)', standard: 'Standard (720p)', best: 'Best (1080p, slow)' }

/** A finished matte: its file (in the project's cache) as a media item the players can open. */
export interface ReadyMatte {
  key: string
  path: string
  item: MediaItem
  frames: number
}

const ready = new Map<string, ReadyMatte>()
let version = 0

/** The mattes on disk, by key (the matte controller fills it; the render plan reads it). */
export const matteStore = {
  get(key: string): ReadyMatte | null {
    return ready.get(key) ?? null
  },
  set(matte: ReadyMatte): void {
    ready.set(matte.key, matte)
    version++
  },
  delete(key: string): void {
    if (ready.delete(key)) version++
  },
  clear(): void {
    if (ready.size) version++
    ready.clear()
  },
  get version(): number {
    return version
  }
}

/** The matte's frames: one per frame of the clip, from its start; `key` is the frame its outline is drawn on. */
export interface MatteSpan {
  start: Ticks
  frames: number
  key: number
}

export function matteSpan(sequence: Sequence, clip: Clip, settings: MatteSettings): MatteSpan {
  const frame = frameTicks(sequence)
  const frames = Math.max(0, Math.round(clip.duration / frame))
  return { start: clip.start, frames, key: Math.min(Math.max(0, frames - 1), Math.max(0, Math.round(settings.offset / frame))) }
}

/** The sequence time of the frame its outline is drawn on. */
export function matteKeyTime(sequence: Sequence, clip: Clip, settings: MatteSettings): Ticks {
  const span = matteSpan(sequence, clip, settings)
  return span.start + span.key * frameTicks(sequence)
}

/** The size a matte is worked out at: the clip's picture, its shortest side brought down to the quality's (even numbers). */
export function matteSize(source: { width: number; height: number }, quality: MatteQuality): { width: number; height: number } {
  const short = Math.min(source.width, source.height)
  const k = Math.min(1, MATTE_SIZES[quality] / short)
  const even = (v: number) => Math.max(2, 2 * Math.round((v * k) / 2))
  return { width: even(source.width), height: even(source.height) }
}

/** The rough shape at `time` (sequence time) as a polygon in frame pixels (rectangles and ellipses as 64-sided polygons). */
export function roughPolygon(shape: MaskShape, time: Ticks): Float32Array {
  const resolved = resolveShape(shape, time)
  if (resolved.kind === 'path') return resolved.polygon ?? new Float32Array()
  const rough = resolved.kind
  const position = resolved.position
  const [w, h] = [resolved.size[0] / 2, resolved.size[1] / 2]
  const r = (resolved.rotation * Math.PI) / 180
  const points: number[] = []
  if (rough === 'rectangle') {
    for (const [x, y] of [[-w, -h], [w, -h], [w, h], [-w, h]] as const) points.push(x, y)
  } else {
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2
      points.push(Math.cos(a) * w, Math.sin(a) * h)
    }
  }
  const out = new Float32Array(points.length)
  for (let i = 0; i < points.length; i += 2) {
    out[i] = position[0] + Math.cos(r) * points[i]! - Math.sin(r) * points[i + 1]!
    out[i + 1] = position[1] + Math.sin(r) * points[i]! + Math.cos(r) * points[i + 1]!
  }
  return out
}

/**
 * The rough shape in the clip's own picture at the outline's frame (through the inverse of the
 * clip's Motion there), scaled to the matte's working size: what SAM 2.1 outlines.
 */
export function roughInSource(sequence: Sequence, clip: Clip, shape: MaskShape, size: { width: number; height: number }, source: { width: number; height: number }): Float32Array | null {
  const settings = shape.matte
  if (!settings) return null
  const at = matteKeyTime(sequence, clip, settings)
  const inverse = inverseMotion(resolveClip(clip, at).motion)
  if (!inverse) return null
  const polygon = roughPolygon(shape, at)
  const out = new Float32Array(polygon.length)
  for (let i = 0; i < polygon.length; i += 2) {
    const p = applyAffine(inverse, polygon[i]!, polygon[i + 1]!)
    out[i] = (p.x * size.width) / source.width
    out[i + 1] = (p.y * size.height) / source.height
  }
  return out
}

const keys = new WeakMap<MaskShape, { clip: Clip; item: MediaItem | undefined; frame: Ticks; key: string }>()

/**
 * What a matte depends on, as a key: the clip's media and how it's placed in it (in, length,
 * speed, direction), its Motion where the outline is drawn (the rough shape is drawn on the
 * frame), the rough shape, the outline's frame (from the clip's start) and the quality. Where the
 * clip is in the sequence, its effects, opacity and the rest of the sequence don't matter (the
 * matte is of the clip as shot). Null when its clip is gone.
 */
export function matteKey(sequence: Sequence, media: readonly MediaItem[], shape: MaskShape): string | null {
  const settings = shape.matte
  if (!settings) return null
  const clip = sequence.clips.find((c) => c.id === settings.clipId)
  if (!clip || clip.adjustment || clip.kind !== 'video') return null
  const item = media.find((m) => m.id === clip.mediaId)
  const frame = frameTicks(sequence)
  const cached = keys.get(shape)
  if (cached && cached.clip === clip && cached.item === item && cached.frame === frame) return cached.key
  const span = matteSpan(sequence, clip, settings)
  const at = span.start + span.key * frame
  const rough = resolveShape(shape, at)
  const key = hashText(
    JSON.stringify({
      v: MATTE_VERSION,
      quality: settings.quality,
      media: item ? { id: item.id, fingerprint: item.fingerprint, colour: item.colour, video: item.info.video } : null,
      clip: { sourceIn: clip.sourceIn, duration: clip.duration, speed: clip.speed, reverse: clip.reverse, speedKeys: clip.keyframes['speed'] ?? null },
      frame,
      key: span.key,
      motion: resolveClip(clip, at).motion,
      rough: { kind: rough.kind, position: rough.position, size: rough.kind === 'path' ? null : rough.size, rotation: rough.rotation, polygon: rough.polygon ? Array.from(rough.polygon, (v) => Math.round(v * 100) / 100) : null }
    })
  )
  keys.set(shape, { clip, item, frame, key })
  return key
}

/**
 * What a matte is made from: the clip alone as shot (its picture, colour-converted, without
 * effects, Motion, opacity, blend mode, mask or transitions), upright on a frame its own size.
 */
export function matteInputSequence(sequence: Sequence, clip: Clip, source: { width: number; height: number }): Sequence {
  const { width, height } = source
  const motion = { positionX: width / 2, positionY: height / 2, scale: 100, scaleWidth: 100, rotation: 0, anchorX: width / 2, anchorY: height / 2 }
  const own: Clip = { ...clip, effects: [], motion, opacity: 100, blendMode: 'normal', mask: null, transitionIn: null, transitionOut: null, keyframes: clip.keyframes['speed'] ? { speed: clip.keyframes['speed'] } : {}, modulation: {} }
  const tracks = sequence.tracks.map((t) => (t.id === clip.trackId ? { ...t, visible: true, solo: false } : t.kind === 'video' ? { ...t, solo: false } : t))
  return { ...sequence, settings: { ...sequence.settings, width, height }, tracks, clips: [own] }
}

/** The matte's frames as a clip: on the clip's span, from the matte's first frame, placed (by the clip's Motion) where the clip is. */
export function matteSourceClip(clip: Clip, matte: ReadyMatte, frame: Ticks): Clip {
  return {
    ...clip,
    id: `matte:${matte.key}`,
    mediaId: matte.item.id,
    name: 'AI Matte',
    duration: Math.min(clip.duration, matte.frames * frame),
    sourceIn: 0,
    speed: 1,
    reverse: false,
    transitionIn: null,
    transitionOut: null,
    effects: [],
    adjustment: false,
    modulation: {},
    keyframes: Object.fromEntries(Object.entries(clip.keyframes).filter(([p]) => p !== 'speed' && p !== 'opacity')),
    mask: null,
    opacity: 100,
    blendMode: 'normal'
  }
}

/** The clip an AI Matte follows, or null. */
export function matteClip(sequence: Sequence, shape: MaskShape): Clip | null {
  const id = shape.matte?.clipId
  return (id && sequence.clips.find((c) => c.id === id && c.kind === 'video' && !c.adjustment)) || null
}

/** Whether a matte's clip shows at `time`. */
export function matteCovers(clip: Clip, time: Ticks): boolean {
  return time >= clip.start && time < clipEnd(clip)
}

/** The clip's picture size (as displayed), for its matte. */
export function matteSourceSize(sequence: Sequence, media: readonly MediaItem[], clip: Clip): { width: number; height: number } {
  return sourceSize(media.find((m) => m.id === clip.mediaId), sequence.settings)
}
