import { effectById } from '../../effects/registry'
import type { BlendMode } from '../project/model'
import { defaultParams, sanitiseValue } from './params'
import { rescaleEffects, type EffectPreset } from './presets'
import type { EffectInstance, EffectManifest, ImageSize, ParamValue } from './types'

/**
 * One effect's presets, as Effect Controls' preset menu shows them (M19, decision 140): Default,
 * the ones that come with ginosa, then yours (saved presets holding just this effect). Applying
 * one sets every setting of the effect that isn't keyframed; links to modulators stay.
 */
export interface EffectLook {
  /** 'default', 'built-in:<id>' or 'user:<id>'. */
  key: string
  name: string
  description: string
  kind: 'default' | 'builtin' | 'user'
  /** Every setting, for an image of the size asked for. */
  params: Record<string, ParamValue>
  /** null: Mix is left as it is. */
  mix: number | null
  blendMode: BlendMode
}

/** A built-in preset in full: the defaults with what it changes. */
function fullParams(manifest: EffectManifest, changes: Record<string, ParamValue>, size: ImageSize): Record<string, ParamValue> {
  const params = defaultParams(manifest, size)
  for (const spec of manifest.params) if (changes[spec.id] !== undefined) params[spec.id] = sanitiseValue(spec, changes[spec.id], size)
  return params
}

/** Every preset of one effect, Default first, for an image of `size`. `user`: the saved preset library. */
export function effectLooks(effectId: string, size: ImageSize, user: readonly EffectPreset[] = []): EffectLook[] {
  const manifest = effectById(effectId)
  if (!manifest) return []
  const looks: EffectLook[] = [{ key: 'default', name: 'Default', description: `${manifest.name} as it comes.`, kind: 'default', params: defaultParams(manifest, size), mix: null, blendMode: 'normal' }]
  for (const preset of manifest.presets ?? []) looks.push({ key: `built-in:${preset.id}`, name: preset.name, description: preset.description, kind: 'builtin', params: fullParams(manifest, preset.params, size), mix: null, blendMode: preset.blendMode ?? 'normal' })
  for (const preset of user) {
    const only = preset.effects.length === 1 ? preset.effects[0]! : null
    if (only?.effectId !== effectId) continue
    const fitted = rescaleEffects([only], preset.size, size)[0]!
    looks.push({ key: `user:${preset.id}`, name: preset.name, description: 'One of your presets.', kind: 'user', params: fullParams(manifest, fitted.params, size), mix: only.mix, blendMode: only.blendMode })
  }
  return looks
}

function same(a: ParamValue | undefined, b: ParamValue | undefined): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b)) return a.every((v, i) => Math.abs(v - (b[i] as number)) < 1e-3)
  return a === b
}

/** The preset an effect's settings are exactly (keyframed ones aside), or null: "Custom". */
export function matchingLook(effect: EffectInstance, looks: readonly EffectLook[]): EffectLook | null {
  const keyframed = (param: string) => (effect.keyframes[param]?.length ?? 0) > 0
  return looks.find((look) => look.blendMode === effect.blendMode && (look.mix === null || keyframed('mix') || same(look.mix, effect.mix)) && Object.entries(look.params).every(([param, value]) => keyframed(param) || same(value, effect.params[param]))) ?? null
}
