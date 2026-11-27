import type { TempoMap } from '../audio/tempo-map'
import type { BandId } from '../audio/analysis'
import { FRAME_RATES, type FrameRateName, type Ticks } from '../time'
import type { Bin, MediaItem } from './media'
import type { EffectInstance } from '../effects/types'
import type { KeyframeMap } from '../keyframes/keyframes'
import type { ModulationMap, Modulator } from '../modulation/types'
import type { Mask, MaskRef } from '../masks/types'

/**
 * The project document. Everything the user can undo lives here; window layouts,
 * selection, the playhead and other UI state do not.
 */

/** 1: M1 (sequence and tracks). 2: M2 adds media and bins. 3: M3 adds clips, markers, sync lock and solo. 4: M4 adds Motion, opacity, blend modes and volume. 5: colour interpretation per media file; clip speed, reverse and transitions. 6: effect stacks and adjustment layers. 7: keyframes. 8: audio analysis sources and the beat grid. 9: modulators and modulation links. 10: shared masks. 11: In and Out on the timeline. 15: multi-camera groups and pieces (W5). 16: AI Matte mask shapes (M17). */
export const PROJECT_SCHEMA_VERSION = 16

export type TrackKind = 'video' | 'audio' | 'automation'

export interface Track {
  id: string
  kind: TrackKind
  name: string
  /** Audio: silenced. Video: hidden from the output (Premiere's eye toggle is `visible`). */
  muted: boolean
  locked: boolean
  visible: boolean
  /** Ripple and insert edits elsewhere also shift this track, keeping it in sync (Premiere's sync lock). */
  syncLock: boolean
  /** When any track of a kind is soloed, only soloed tracks of that kind are seen or heard. */
  solo: boolean
}

/**
 * The Photoshop blend modes, applied to display (gamma-encoded) values, for clips,
 * adjustment layers and every effect. The order is the shader's mode number (blend.wgsl).
 */
export const BLEND_MODES = [
  { id: 'normal', label: 'Normal' },
  { id: 'darken', label: 'Darken' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'color-burn', label: 'Color Burn' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'screen', label: 'Screen' },
  { id: 'color-dodge', label: 'Color Dodge' },
  { id: 'add', label: 'Linear Dodge (Add)' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'hard-light', label: 'Hard Light' },
  { id: 'difference', label: 'Difference' },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'linear-burn', label: 'Linear Burn' },
  { id: 'vivid-light', label: 'Vivid Light' },
  { id: 'linear-light', label: 'Linear Light' },
  { id: 'pin-light', label: 'Pin Light' },
  { id: 'hard-mix', label: 'Hard Mix' },
  { id: 'subtract', label: 'Subtract' },
  { id: 'divide', label: 'Divide' },
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'color', label: 'Color' },
  { id: 'luminosity', label: 'Luminosity' }
] as const

/** Blend modes in Photoshop's menu order, with separators between its groups. */
export const BLEND_MENU: ReadonlyArray<BlendMode | '-'> = [
  'normal', '-',
  'darken', 'multiply', 'color-burn', 'linear-burn', '-',
  'lighten', 'screen', 'color-dodge', 'add', '-',
  'overlay', 'soft-light', 'hard-light', 'vivid-light', 'linear-light', 'pin-light', 'hard-mix', '-',
  'difference', 'exclusion', 'subtract', 'divide', '-',
  'hue', 'saturation', 'color', 'luminosity'
]

export type BlendMode = (typeof BLEND_MODES)[number]['id']

/**
 * Premiere's Motion. Position is in sequence pixels, anchor in source pixels (both the
 * centre by default). Scale is a percentage of the source's native size; Scale Width
 * stretches horizontally on top of it (100 = no stretch). Rotation is in degrees, clockwise.
 */
export interface Motion {
  positionX: number
  positionY: number
  scale: number
  scaleWidth: number
  rotation: number
  anchorX: number
  anchorY: number
}

/**
 * A piece of media on a track. Positions are integer ticks on the sequence's frame
 * grid; `sourceIn` is where in the media file the clip starts.
 */
export interface Clip {
  id: string
  trackId: string
  mediaId: string
  /** Matches the kind of its track. */
  kind: TrackKind
  name: string
  start: Ticks
  duration: Ticks
  sourceIn: Ticks
  /** Clips sharing a link id move, trim, split and delete together (a camera clip's picture and sound). */
  linkId: string | null
  /** Video clips: transform, opacity (0–100) and blend mode. */
  motion: Motion
  opacity: number
  blendMode: BlendMode
  /** Audio clips: gain in dB (0 = unchanged). */
  volume: number
  /** Playback speed: 1 = 100%; 0 = frame hold (the frame at `sourceIn` for the whole clip). */
  speed: number
  /** Plays its media backwards. */
  reverse: boolean
  /** A cross-dissolve from the clip before it (centred on the cut), or a fade in if nothing is there. */
  transitionIn: Transition | null
  /** A fade out at the clip's end (used when nothing follows the clip). */
  transitionOut: Transition | null
  /** Effects, top to bottom. A clip's run on it before its Motion; an adjustment layer's on everything below it. */
  effects: EffectInstance[]
  /** An adjustment layer: a video-track item with no media, whose effects apply to the tracks beneath it. */
  adjustment: boolean
  /**
   * Keyframes for the clip's own properties (Position, Scale, Scale Width, Rotation, Anchor
   * Point, Opacity, Volume, Speed), times in ticks from the clip's start. A property with
   * keyframes ignores its value above. Effects keep theirs in each EffectInstance.
   */
  keyframes: KeyframeMap
  /** Modulation links by property (same keys as keyframes): which modulators drive it and how. */
  modulation: ModulationMap
  /** Video clips' own mask (M9): where an adjustment layer applies, or where a clip shows (outside it, the clip is transparent). Always null on audio clips. */
  mask: MaskRef | null
  /** An automation clip's curve (W2, decision 127): only on automation tracks, which hold nothing else. */
  automation?: AutomationCurve
  /**
   * A multi-camera piece (W5, decision 134): this stretch of a group's angle, copied in sync from
   * the clip on the angle's track with its effects (`angleEffects`, by id: the ones that came with
   * the angle; any others were added to the piece). Switching its angle swaps those for the new
   * angle's and keeps the rest.
   */
  multicam?: { groupId: string; angleId: string; angleEffects: string[] }
}

/** The keys a multi-camera group's angles sit on, in order (decision 134, your Multi-Camera design of 20 Nov): 1–9 and 0. */
export const MULTICAM_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const

/** A favourite part of a take (W5.4): a stretch of one clip's media, in its source time. */
export interface Favourite {
  id: string
  clipId: string
  from: Ticks
  to: Ticks
}

/** One camera of a multi-camera group: a video track (its takes, synced to the song), on a key. */
export interface MulticamAngle {
  id: string
  trackId: string
  key: string
  /** B-roll (W5.4): not synced; Automatic places its favourites anywhere. */
  bRoll: boolean
  favourites: Favourite[]
}

/** A multi-camera group (W5, decision 134): its angles, and the track its pieces go on. */
export interface MulticamGroup {
  id: string
  name: string
  programTrackId: string
  angles: MulticamAngle[]
}

/** How an automation curve travels from a point to the next (FL Studio's point modes, W2). */
export const AUTOMATION_SHAPES = ['single', 'double', 'hold', 'stairs', 'smooth-stairs', 'pulse', 'wave'] as const
export type AutomationShape = (typeof AUTOMATION_SHAPES)[number]

export interface AutomationPoint {
  /** Ticks into the clip's curve (its source time: trimming the clip's start hides the curve's beginning, as with footage). */
  time: Ticks
  /** 0–1: from the bottom to the top of each linked value's range. */
  value: number
  /** The stretch from this point to the next. */
  shape: AutomationShape
  /** −1 to 1: how the stretch bends (single and double curves) or how many steps or cycles it makes (stairs, pulse, wave). */
  tension: number
}

export interface AutomationCurve {
  /** The modulator carrying the curve to the values linked to it. Clips split or copied from one share it, and so its links. */
  modulatorId: string
  /** At least one, in time order. */
  points: AutomationPoint[]
  /** A tempo clip (W2.3): its curve also sets the tempo, 0 to 1 from `min` to `max` BPM. */
  tempo?: { min: number; max: number }
}

export interface Transition {
  kind: 'cross-dissolve'
  duration: Ticks
}

export interface Marker {
  id: string
  time: Ticks
  name: string
}

export interface SequenceSettings {
  width: number
  height: number
  frameRate: FrameRateName
  sampleRate: number
}

export interface Sequence {
  id: string
  name: string
  settings: SequenceSettings
  /** All tracks; video and audio are told apart by `kind`. Order within a kind is V1, V2… / A1, A2… */
  tracks: Track[]
  /** Every clip on every track, in no particular order. */
  clips: Clip[]
  markers: Marker[]
  /** Sounds analysed for tempo and (from M8 part 2) modulation, each with a name such as "Song" or "Drums". */
  audioSources: AudioSource[]
  /** The tempo grid: beats and bars on the ruler, and snapping targets. Null until set. */
  beatGrid: BeatGrid | null
  /** Modulators: signals (audio, tempo, LFO, random) shaped into 0–1 movement for linked values. */
  modulators: Modulator[]
  /** Shared masks (M9), used by effects and adjustment layers. */
  masks: Mask[]
  /** The timeline's In and Out (decision 59): Enter renders between them. Out is the end of its frame. */
  marks: { in: Ticks | null; out: Ticks | null }
  /** The drum sequencer (M12, the Channel Rack): rows of steps that fire effects. */
  rack: Rack
  /** Multi-camera groups (W5, decision 134). */
  multicam: MulticamGroup[]
  /**
   * Each effect source's colour (M18): its place in the colour list (11 colours, then round
   * again with a numeral), by source key (source-colours.ts). Kept up to date by every timeline edit.
   */
  sourceColours?: Record<string, number>
}

/**
 * One channel of the Channel Rack (M12's row; W3 adds strength and nudge), e.g. Kick. Its cubes
 * live in the sections. Each channel drives a modulator of its own (source `pattern`), which
 * links to any values.
 */
export interface RackRow {
  id: string
  name: string
  /** The light: a channel that's off fires nothing (its cubes are kept). */
  enabled: boolean
  /** 0–75%: every second 16th fires later by this share of a 16th. */
  swing: number
  /** Where a row's band-based auto-fill takes hits from (M12). */
  band: BandId
  /** The modulator made with the channel (renamed and removed with it). Others can listen to it too. */
  modulatorId: string | null
  /** 0–150%: how far everything it moves goes (the volume knob). */
  strength: number
  /** −50 to 50% of a 16th: its hits fire earlier or later (the left/right knob). */
  nudge: number
  /** What Automatic Detection fills it with, if anything. */
  detect: RackDetect | null
}

export type RackDetect = 'kick' | 'clap' | 'hihat' | 'bass'

/** One cube: a 16th in its section's loop, and how far it pushes each linked value (link id → −100 to 100%; a link not listed: 100%). */
export interface RackCube {
  step: number
  amounts: Record<string, number>
  /**
   * Automatic Detection's doubt (W4.6): most of the hits it stands for were heard by only one of
   * the channel's two checks. The cube shows a mark until you keep or delete it.
   */
  doubtful?: true
}

/**
 * A stretch of the song in whole bars (W3, decision 107). Sections run on from bar 1, one after
 * another; each holds its channels' cubes for its whole length, 16 to a bar, so it shows the song
 * as it plays (decision 130; until 20 Nov a two-bar loop repeated through it).
 */
export interface RackSection {
  id: string
  /** 1–16. */
  bars: number
  /** Cubes by channel id, sorted by step. */
  cubes: Record<string, RackCube[]>
}

export interface Rack {
  rows: RackRow[]
  sections: RackSection[]
}

export const MAX_SECTION_BARS = 16
/** A new section, and each of Detect's: 4 bars (your change, 19 Nov; it was 8). */
export const DEFAULT_SECTION_BARS = 4
/** Until project format 14, a section's cubes were a loop this many bars long (or the section, if shorter) that repeated through it. */
export const OLD_LOOP_BARS = 2

/** 16th notes to a beat. */
export const STEPS_PER_BEAT = 4

/**
 * A sound to analyse: one audio clip, every clip on a track (even a muted one, used as a
 * sidechain), or the mix as heard. Analysis results live in the cache; this is just the
 * choice, so clearing the cache loses nothing.
 */
export interface AudioSource {
  id: string
  name: string
  kind: 'clip' | 'track' | 'mix'
  /** The clip or track; null for the mix. */
  target: string | null
}

/** A constant tempo. Your corrections (BPM, downbeat) live here, in the project, never in the cache. */
export interface BeatGrid {
  bpm: number
  /** Sequence time of the first beat of a bar (any bar: the grid runs both ways from it). */
  downbeat: Ticks
  beatsPerBar: number
  /** The source whose detected tempo this started from, or null when entered by hand. */
  sourceId: string | null
  /**
   * Tempo automation (W2.3): the tempo map laid over `bpm` by the sequence's tempo clips. Never
   * saved and never in the project's state: `tempoGrid(sequence)` adds it to a copy.
   */
  map?: TempoMap
}

export interface Project {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION
  id: string
  name: string
  createdAt: string
  sequence: Sequence
  media: MediaItem[]
  bins: Bin[]
}

export const RESOLUTION_PRESETS = [
  { label: 'HD 1080p (16:9)', width: 1920, height: 1080 },
  { label: 'Vertical 1080 × 1920 (9:16)', width: 1080, height: 1920 },
  { label: 'Square 1080 × 1080', width: 1080, height: 1080 },
  { label: 'Portrait 1080 × 1350 (4:5)', width: 1080, height: 1350 },
  { label: 'UHD 4K (16:9)', width: 3840, height: 2160 }
] as const

export const MIN_DIMENSION = 16
export const MAX_DIMENSION = 8192

export type IdFactory = () => string

export const defaultId: IdFactory = () => globalThis.crypto.randomUUID()

export function createTrack(kind: TrackKind, index: number, createId: IdFactory = defaultId): Track {
  return {
    id: createId(),
    kind,
    name: kind === 'automation' ? `Auto ${index + 1}` : `${kind === 'video' ? 'V' : 'A'}${index + 1}`,
    muted: false,
    locked: false,
    visible: true,
    syncLock: true,
    solo: false
  }
}

export interface NewProjectOptions {
  name: string
  settings?: Partial<SequenceSettings>
  createId?: IdFactory
  now?: () => Date
}

/** A new project: one sequence with three video and three audio tracks, like Premiere's default. */
export function createProject({ name, settings, createId = defaultId, now = () => new Date() }: NewProjectOptions): Project {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: createId(),
    name,
    createdAt: now().toISOString(),
    sequence: {
      id: createId(),
      name: 'Sequence 1',
      settings: {
        width: settings?.width ?? 1920,
        height: settings?.height ?? 1080,
        frameRate: settings?.frameRate ?? '25',
        sampleRate: settings?.sampleRate ?? 48_000
      },
      tracks: [
        createTrack('video', 0, createId),
        createTrack('video', 1, createId),
        createTrack('video', 2, createId),
        createTrack('audio', 0, createId),
        createTrack('audio', 1, createId),
        createTrack('audio', 2, createId)
      ],
      clips: [],
      markers: [],
      audioSources: [],
      beatGrid: null,
      modulators: [],
      masks: [],
      marks: { in: null, out: null },
      rack: { rows: [], sections: [] },
      multicam: [],
      sourceColours: {}
    },
    media: [],
    bins: []
  }
}

export function tracksOfKind(sequence: Sequence, kind: TrackKind): Track[] {
  return sequence.tracks.filter((track) => track.kind === kind)
}

export function frameRateOf(settings: SequenceSettings) {
  return FRAME_RATES[settings.frameRate]
}
