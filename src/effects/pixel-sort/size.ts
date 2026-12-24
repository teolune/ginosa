import type { ImageSize, ParamValue } from '../../engine/effects/types'

/**
 * Pixel Sort's sizes. It works on strips: one column per strip across the streaks (Thickness), and along them
 * the picture made shorter by a power of two so that a streak is never more than MAX_RUN values long. That's
 * what keeps long streaks fast, and it can't be seen: along a streak the colours are in order anyway.
 */
export const MAX_RUN = 96

export const sortVertical = (p: Record<string, ParamValue>): boolean => p['direction'] !== 'right' && p['direction'] !== 'left'

export function sortLayout(input: ImageSize, p: Record<string, ParamValue>): { across: number; along: number; thick: number; factor: number; run: number } | null {
  const vertical = sortVertical(p)
  const along = vertical ? input.height : input.width
  const streak = (Math.max(0, Number(p['streak'] ?? 0)) / 100) * along
  if (!(streak >= 2)) return null
  const thick = Math.max(1, Math.floor((Number(p['thickness'] ?? 1.5) * input.height) / 1080 + 0.5))
  // At 4K it starts at half: as fine as 1080p at full.
  let factor = input.height >= 2160 ? 2 : 1
  while (streak / factor > MAX_RUN) factor *= 2
  return { across: Math.ceil((vertical ? input.width : input.height) / thick), along: Math.ceil(along / factor), thick, factor, run: streak / factor }
}

export function sortSize(input: ImageSize, p: Record<string, ParamValue>): ImageSize {
  const l = sortLayout(input, p)
  return l ? { width: l.across, height: l.along } : { width: 1, height: 1 }
}
