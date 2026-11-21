/**
 * Colour scopes (M16, decision 135): what Lumetri Scopes shows, worked out from a picture's
 * own values (display R′G′B′, Rec.709, 0–1; a little below 0 and above 1 can be there too).
 * Each scope is counts: how many pixels fall in each place, which the window draws.
 */

/** A picture: R, G, B per pixel, row by row. */
export interface ScopeImage {
  width: number
  height: number
  rgb: Float32Array
}

/** The waveform's range: −10% to 110% (so overs and unders show). */
export const WAVE_LOW = -0.1
export const WAVE_HIGH = 1.1

export const LUMA = [0.2126, 0.7152, 0.0722] as const

export function luma(r: number, g: number, b: number): number {
  return LUMA[0] * r + LUMA[1] * g + LUMA[2] * b
}

/** Cb and Cr (Rec.709, each ±0.5 at full saturation). */
export function chromaOf(r: number, g: number, b: number): [number, number] {
  const y = luma(r, g, b)
  return [(b - y) / 1.8556, (r - y) / 1.5748]
}

const levelOf = (v: number, levels: number) => Math.min(levels - 1, Math.max(0, Math.round(((v - WAVE_LOW) / (WAVE_HIGH - WAVE_LOW)) * (levels - 1))))

/** Counts by column (across the picture) and level (bottom to top): `columns × levels`, column by column. */
export interface Trace {
  columns: number
  levels: number
  counts: Uint32Array
}

function trace(columns: number, levels: number): Trace {
  return { columns, levels, counts: new Uint32Array(columns * levels) }
}

/** The waveform: luma, or R, G and B each. Columns follow the picture's x. */
export function waveform(img: ScopeImage, mode: 'luma' | 'rgb', columns = img.width, levels = 256): Trace[] {
  const out = mode === 'luma' ? [trace(columns, levels)] : [trace(columns, levels), trace(columns, levels), trace(columns, levels)]
  const { width, height, rgb } = img
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      const col = Math.min(columns - 1, Math.floor((x * columns) / width))
      if (mode === 'luma') out[0]!.counts[col * levels + levelOf(luma(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!), levels)]!++
      else for (let c = 0; c < 3; c++) out[c]!.counts[col * levels + levelOf(rgb[i + c]!, levels)]!++
    }
  }
  return out
}

/** The vectorscope: counts on a `size × size` grid, Cb to the right, Cr up; ±0.5 reaches `reach` of the way to the edge. */
export interface Vectors {
  size: number
  reach: number
  counts: Uint32Array
}

export const VECTOR_REACH = 0.9

/** Where (Cb, Cr) falls on the vectorscope, in its grid's pixels (y down). */
export function vectorPlace(cb: number, cr: number, size: number, reach = VECTOR_REACH): [number, number] {
  const half = size / 2
  return [half + (cb / 0.5) * reach * half, half - (cr / 0.5) * reach * half]
}

export function vectorscope(img: ScopeImage, size = 256): Vectors {
  const counts = new Uint32Array(size * size)
  const { rgb } = img
  for (let i = 0; i < rgb.length; i += 3) {
    const [cb, cr] = chromaOf(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!)
    const [x, y] = vectorPlace(cb, cr, size)
    const xi = Math.round(x)
    const yi = Math.round(y)
    if (xi >= 0 && xi < size && yi >= 0 && yi < size) counts[yi * size + xi]!++
  }
  return { size, reach: VECTOR_REACH, counts }
}

/** The 75% colour bars' targets on the vectorscope, as on a broadcast scope. */
export const TARGETS = [
  { label: 'R', rgb: [0.75, 0, 0] },
  { label: 'Mg', rgb: [0.75, 0, 0.75] },
  { label: 'B', rgb: [0, 0, 0.75] },
  { label: 'Cy', rgb: [0, 0.75, 0.75] },
  { label: 'G', rgb: [0, 0.75, 0] },
  { label: 'Yl', rgb: [0.75, 0.75, 0] }
].map((t) => ({ ...t, chroma: chromaOf(t.rgb[0]!, t.rgb[1]!, t.rgb[2]!) }))

/** The skin-tone line: 123° from Cb towards Cr, where every skin tone falls. */
export const SKIN_ANGLE = 123

/** The histogram: counts by level for R, G, B and luma. */
export interface Histogram {
  bins: number
  r: Uint32Array
  g: Uint32Array
  b: Uint32Array
  luma: Uint32Array
}

export function histogram(img: ScopeImage, bins = 256): Histogram {
  const h: Histogram = { bins, r: new Uint32Array(bins), g: new Uint32Array(bins), b: new Uint32Array(bins), luma: new Uint32Array(bins) }
  const bin = (v: number) => Math.min(bins - 1, Math.max(0, Math.round(v * (bins - 1))))
  const { rgb } = img
  for (let i = 0; i < rgb.length; i += 3) {
    h.r[bin(rgb[i]!)]!++
    h.g[bin(rgb[i + 1]!)]!++
    h.b[bin(rgb[i + 2]!)]!++
    h.luma[bin(luma(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!))]!++
  }
  return h
}

/** The level (0–1 of the waveform's height, bottom up) a value is drawn at. */
export function waveLevel(v: number): number {
  return (v - WAVE_LOW) / (WAVE_HIGH - WAVE_LOW)
}
