import { effectById } from '../../effects/registry'
import { automationValue } from '../automation/curve'
import type { EffectInstance } from '../effects/types'
import type { Clip, Sequence } from '../project/model'
import type { Ticks } from '../time'
import type { VideoLayer } from './render-plan'
import { sourceColour, sourceKey } from './source-colours'
import { clipEnd } from './timeline'

/**
 * Performance Mode (M18, decision 124): effects don't run in the preview; each effect source
 * playing shows as a square of its colour (source-colours.ts) along the top of the frame: an adjustment layer, an
 * effect on a clip, an automation clip. Its brightness follows its strength (Mix, the layer's
 * opacity) and what moves it now (its linked values, an automation clip's curve), so the rhythm
 * still shows.
 */

export interface EffectSquare {
  key: string
  name: string
  /** Its source's colour (source-colours.ts), and the round's numeral drawn in it ('' in the first round). */
  colour: string
  numeral: string
  /** 0–1. */
  level: number
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/**
 * How strongly an effect shows now: its Mix, times where its linked values are in their ranges
 * (their mean; 1 when nothing is linked). `stored` has its links; `now` its values at this moment.
 */
export function effectStrength(stored: EffectInstance | undefined, now: EffectInstance): number {
  const manifest = effectById(now.effectId)
  const mix = now.mix / 100
  const linked = Object.entries(stored?.modulation ?? {}).filter(([, links]) => links?.length)
  const levels: number[] = []
  for (const [param] of linked) {
    const spec = manifest?.params.find((p) => p.id === param)
    const value = now.params[param]
    if (!spec || spec.type !== 'number' || typeof value !== 'number' || spec.max <= spec.min) continue
    levels.push(clamp((value - spec.min) / (spec.max - spec.min)))
  }
  return clamp(mix * (levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : 1))
}

/** The squares for the layers playing at `time` (from the render plan), and the automation clips there. */
export function effectSquares(sequence: Sequence, layers: readonly VideoLayer[], time: Ticks): EffectSquare[] {
  const out: EffectSquare[] = []
  for (const layer of layers) {
    if (layer.motionFor || layer.matteFor) continue
    const clip = layer.clip
    const on = clip.effects.filter((e) => e.enabled)
    if (on.length === 0) continue
    const stored = sequence.clips.find((c) => c.id === clip.id)
    const strength = (e: EffectInstance) => effectStrength(stored?.effects.find((x) => x.id === e.id), e)
    if (clip.adjustment) {
      const level = (clip.opacity / 100) * layer.weight * (on.map(strength).reduce((a, b) => a + b, 0) / on.length)
      out.push({ key: sourceKey(clip.id), name: clip.name, ...sourceColour(sequence, sourceKey(clip.id)), level: clamp(level) })
    } else {
      for (const e of on) out.push({ key: sourceKey(clip.id, e.id), name: `${clip.name} › ${effectById(e.effectId)?.name ?? 'Effect'}`, ...sourceColour(sequence, sourceKey(clip.id, e.id)), level: clamp(strength(e) * layer.weight) })
    }
  }
  for (const clip of sequence.clips) {
    if (clip.kind !== 'automation' || !clip.automation || time < clip.start || time >= clipEnd(clip)) continue
    out.push({ key: sourceKey(clip.id), name: clip.name, ...sourceColour(sequence, sourceKey(clip.id)), level: clamp(automationValue(clip.automation.points, clip.sourceIn + (time - clip.start))) })
  }
  return out
}

/**
 * How large a clip is shown, as a part of its own size (decision 114): the largest its Scale
 * (and Scale Width) reaches over its keyframes, so a stateful effect keeps one size while it
 * animates. Linked to a modulator (no limit known): 1, its own size.
 */
export function shownScale(clip: Clip): number {
  if (clip.modulation['scale']?.length || clip.modulation['scaleWidth']?.length) return 1
  const most = (param: 'scale' | 'scaleWidth') => Math.max(Number(clip.motion[param]), ...(clip.keyframes[param] ?? []).map((k) => Number(k.value)).filter(Number.isFinite)) / 100
  const scale = most('scale')
  return Math.max(scale, scale * most('scaleWidth'))
}
