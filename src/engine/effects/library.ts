import { EFFECTS, effectById } from '../../effects/registry'
import { BEAT_EFFECTS, beatProblem, type BeatEffect } from '../timeline/beat-effects'
import type { EffectManifest, ParamValue } from './types'

/**
 * The effects menu (M19, decision 140): its categories (the tiles), what's in each, and what it
 * remembers for every project: favourites and the beat effects you made.
 */
export type LibraryCategory = 'beat' | 'favourites' | 'colour' | 'time' | 'glitch' | 'impact' | 'texture' | 'lofi' | 'presets'

export const LIBRARY_CATEGORIES: ReadonlyArray<{ id: LibraryCategory; name: string; description: string }> = [
  { id: 'beat', name: 'On the Beat', description: 'Effects for the Channel Rack: drag one onto a channel and every cube sets it off.' },
  { id: 'favourites', name: 'Favourites', description: 'Everything you gave a star.' },
  { id: 'colour', name: 'Colour', description: 'Light, colour and looks.' },
  { id: 'time', name: 'Datamosh', description: 'Datamosh, feedback and time.' },
  { id: 'glitch', name: 'Glitch', description: 'Pictures that come apart.' },
  { id: 'impact', name: 'Impact', description: 'Shakes, flashes, glows and moves: the ones that hit.' },
  { id: 'texture', name: 'Texture', description: 'Grain, blocks and blur.' },
  { id: 'lofi', name: 'Lo-fi', description: 'Old tapes, screens and cameras.' },
  { id: 'presets', name: 'Your Presets', description: 'Stacks of effects you saved from Effect Controls.' }
]

/** Which tile each manifest category belongs to. */
const TILE_OF: Record<string, LibraryCategory> = { 'Colour & Light': 'colour', Colour: 'colour', Time: 'time', 'Noise & Grain': 'texture', Stylize: 'texture', Glitch: 'glitch', Impact: 'impact', Distort: 'impact', 'Lo-fi': 'lofi' }

export function libraryCategoryOf(effect: EffectManifest): LibraryCategory {
  return TILE_OF[effect.category] ?? 'texture'
}

export function effectsIn(category: LibraryCategory): EffectManifest[] {
  return EFFECTS.filter((e) => libraryCategoryOf(e) === category).sort((a, b) => a.name.localeCompare(b.name))
}

/** What the menu keeps between projects. Favourites are 'effect:<id>', 'beat:<id>' or 'preset:<id>'. */
export interface EffectsMenu {
  favourites: string[]
  beats: BeatEffect[]
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const isValue = (v: unknown): v is ParamValue => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' || typeof v === 'string'

/** The menu's file as stored; anything damaged is skipped rather than failing the whole menu. */
export function parseEffectsMenu(raw: unknown): EffectsMenu {
  const menu: EffectsMenu = { favourites: [], beats: [] }
  if (!isObject(raw)) return menu
  if (Array.isArray(raw['favourites'])) menu.favourites = [...new Set(raw['favourites'].filter((f): f is string => typeof f === 'string'))]
  if (!Array.isArray(raw['beats'])) return menu
  const taken = new Set(BEAT_EFFECTS.map((b) => b.id))
  for (const b of raw['beats']) {
    if (!isObject(b) || typeof b['id'] !== 'string' || typeof b['name'] !== 'string' || typeof b['effectId'] !== 'string' || !Array.isArray(b['moves']) || taken.has(b['id'])) continue
    const rest = Object.fromEntries(Object.entries(isObject(b['rest']) ? b['rest'] : {}).filter((e): e is [string, ParamValue] => isValue(e[1])))
    const moves = b['moves'].filter(isObject).map((m) => ({ param: String(m['param']), amount: Number(m['amount']) }))
    const beat: BeatEffect = { id: b['id'], name: b['name'], description: typeof b['description'] === 'string' ? b['description'] : '', effectId: b['effectId'], rest, moves }
    // One for an effect this version doesn't have is kept (a later version may), but nothing else broken is.
    if (effectById(beat.effectId) && beatProblem(beat)) continue
    taken.add(beat.id)
    menu.beats.push(beat)
  }
  return menu
}
