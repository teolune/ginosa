import type { Sequence } from '../project/model'

/**
 * Effect sources' colours (M18, your list of 27 Nov): Performance Mode's squares. Each effect
 * source (an adjustment layer, an effect on a clip, an automation clip) holds a colour: when one
 * is made it takes the first colour free, and keeps it (it's saved with the project, so it stays
 * the same while you play and edit). Once all 11 are taken, they come round again with a roman
 * numeral in them: I for the second round, II for the third, and so on. A source deleted frees
 * its colour for the next one made.
 */

export const SOURCE_COLOURS = ['#F2A7B8', '#F3B1A2', '#F5C6A5', '#F1E2A5', '#BFD5AE', '#B6E0D2', '#B7DFE7', '#B7D4EF', '#C1C7ED', '#D1BCEC', '#E0C1E5'] as const

type Sourced = Pick<Sequence, 'tracks' | 'clips' | 'sourceColours'>

/** A source's key: an adjustment layer's or automation clip's id; `<clip id>:<effect id>` for an effect on a clip. */
export function sourceKey(clipId: string, effectId: string | null = null): string {
  return effectId === null ? clipId : `${clipId}:${effectId}`
}

/** Every effect source in the sequence, in the order new ones take colours: by track (video, then automation), then time, then place in the stack. */
export function colourSources(sequence: Pick<Sequence, 'tracks' | 'clips'>): string[] {
  const order = new Map(sequence.tracks.filter((t) => t.kind !== 'audio').map((t, i) => [t.id, t.kind === 'automation' ? 1000 + i : i]))
  const clips = sequence.clips.filter((c) => order.has(c.trackId) && (c.kind === 'video' || c.kind === 'automation'))
  clips.sort((a, b) => order.get(a.trackId)! - order.get(b.trackId)! || a.start - b.start || (a.id < b.id ? -1 : 1))
  const out: string[] = []
  for (const clip of clips) {
    if (clip.kind === 'automation' || clip.adjustment) out.push(sourceKey(clip.id))
    else for (const effect of clip.effects) out.push(sourceKey(clip.id, effect.id))
  }
  return out
}

/**
 * Gives every source without a colour the first one free, and lets go of those of sources that
 * are gone (or that two sources share, after a copy). Run after every timeline edit.
 */
export function assignSourceColours(sequence: Sourced): void {
  const keys = colourSources(sequence)
  const before = sequence.sourceColours ?? {}
  const next: Record<string, number> = {}
  const used = new Set<number>()
  for (const key of keys) {
    const index = before[key]
    if (index !== undefined && Number.isInteger(index) && index >= 0 && !used.has(index)) {
      next[key] = index
      used.add(index)
    }
  }
  let free = 0
  for (const key of keys) {
    if (next[key] !== undefined) continue
    while (used.has(free)) free++
    next[key] = free
    used.add(free)
  }
  const same = Object.keys(next).length === Object.keys(before).length && Object.entries(next).every(([k, v]) => before[k] === v)
  if (!same) sequence.sourceColours = next
}

/** 1 → I, 2 → II, 4 → IV… */
export function roman(n: number): string {
  const parts: Array<[number, string]> = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let out = ''
  for (const [value, letters] of parts) while (n >= value) (out += letters), (n -= value)
  return out
}

/** A colour by its place: the list's colour, and the round's numeral ('' in the first round). */
export function colourAt(index: number): { colour: string; numeral: string } {
  const i = Math.max(0, Math.floor(index))
  return { colour: SOURCE_COLOURS[i % SOURCE_COLOURS.length]!, numeral: i >= SOURCE_COLOURS.length ? roman(Math.floor(i / SOURCE_COLOURS.length)) : '' }
}

/** A source's colour (the first colour if it hasn't one yet). */
export function sourceColour(sequence: Pick<Sequence, 'sourceColours'>, key: string): { colour: string; numeral: string } {
  return colourAt(sequence.sourceColours?.[key] ?? 0)
}
