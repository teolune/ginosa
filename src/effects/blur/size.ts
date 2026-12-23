import type { ImageSize, ParamValue } from '../../engine/effects/types'

/**
 * Blur's sizes (shared by the manifest, which sizes the passes, and the CPU reference). Amount
 * is a share of the picture's height, so it looks the same at any resolution: 100% is a radius
 * of a quarter of it. Big blurs work on a picture made smaller by a power of two (each way it
 * blurs), which costs the same however big the blur is and can't be seen in the result.
 */

/** The blur's sigma in pixels at 100%, as a share of the height (half the radius). */
export const SIGMA_AT_FULL = 0.125
/** Under this sigma (in pixels) the effect is off. */
export const SIGMA_OFF = 0.3
/** The picture is made smaller until its sigma is under twice this. */
const SIGMA_SMALL = 2
export const MAX_REDUCE = 32

export function blurSigma(input: ImageSize, params: Record<string, ParamValue>): number {
  return (Math.max(0, Number(params.amount ?? 10)) / 100) * SIGMA_AT_FULL * input.height
}

/** How many times smaller the picture is made, across and down. Null: off. */
export function blurReduce(input: ImageSize, params: Record<string, ParamValue>): { x: number; y: number } | null {
  const sigma = blurSigma(input, params)
  if (!(sigma >= SIGMA_OFF)) return null
  const f = Math.min(MAX_REDUCE, 2 ** Math.max(0, Math.floor(Math.log2(sigma / SIGMA_SMALL))))
  const fits = (size: number) => {
    let g = f
    while (g > 1 && size < g * 2) g /= 2
    return g
  }
  return { x: params.direction === 'vertical' ? 1 : fits(input.width), y: params.direction === 'horizontal' ? 1 : fits(input.height) }
}

/** Every pass's size: the reduced picture (1 × 1 when it's off). */
export function blurSize(input: ImageSize, params: Record<string, ParamValue>): ImageSize {
  const f = blurReduce(input, params)
  return f ? { width: Math.ceil(input.width / f.x), height: Math.ceil(input.height / f.y) } : { width: 1, height: 1 }
}
