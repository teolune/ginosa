import type { ImageSize, ParamValue } from '../../engine/effects/types'
import { blurReduce, blurSigma } from '../blur/size'

/** Glow works on a smaller picture, as Blur does (its Radius is Blur's Amount). */
const asBlur = (p: Record<string, ParamValue>) => ({ amount: Math.max(0.5, Number(p['radius'] ?? 25)), direction: 'both' })

export const glowSigma = (input: ImageSize, p: Record<string, ParamValue>): number => blurSigma(input, asBlur(p))

export function glowReduce(input: ImageSize, p: Record<string, ParamValue>): number {
  if (!(Number(p['amount'] ?? 0) > 0)) return 0
  const f = blurReduce(input, asBlur(p))
  return f ? Math.min(f.x, f.y) : 1
}
/** The bright parts, made smaller (1 × 1: off). */
export function glowSize(input: ImageSize, p: Record<string, ParamValue>): ImageSize {
  const f = glowReduce(input, p)
  return f ? { width: Math.ceil(input.width / f), height: Math.ceil(input.height / f) } : { width: 1, height: 1 }
}
/** Two blurs side by side: the wide one, then the tight one. */
export function glowPairSize(input: ImageSize, p: Record<string, ParamValue>): ImageSize {
  const s = glowSize(input, p)
  return s.width === 1 && s.height === 1 ? s : { width: s.width * 2, height: s.height }
}
