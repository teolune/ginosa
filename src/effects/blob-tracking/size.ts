import type { ImageSize } from '../../engine/effects/types'

/**
 * Blob Tracking looks for its targets on a small map of the picture, about 5200 square cells whatever the
 * picture's size (96 × 54 for 16:9), so it finds the same ones at any resolution.
 */
export const CELLS = 5184
/** Boxes at most: each has a slot it keeps for as long as it holds its target. */
export const SLOTS = 32
/** Cells to a tile: the map is searched for new targets a tile at a time. */
export const TILE = 6

export function blobGrid(input: ImageSize): ImageSize {
  const cell = Math.sqrt((input.width * input.height) / CELLS)
  return { width: Math.max(8, Math.floor(input.width / cell + 0.5)), height: Math.max(8, Math.floor(input.height / cell + 0.5)) }
}
export const blobTiles = (g: ImageSize): ImageSize => ({ width: Math.ceil(g.width / TILE), height: Math.ceil(g.height / TILE) })
/** The map with its tiles underneath, in one image. */
export function blobMap(input: ImageSize): ImageSize {
  const g = blobGrid(input)
  return { width: g.width, height: g.height + blobTiles(g).height }
}
