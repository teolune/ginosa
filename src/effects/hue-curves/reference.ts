import { fromOklab, toDisplay, toLinear, toOklab } from '../../engine/effects/colour-spaces'
import { shapedCurveTable, tableValue } from '../../engine/effects/curves'

/** The CPU version of shader.wgsl, for tests: display R'G'B' in, display out. Reads the same baked tables. */
export interface HueCurvesParams {
  hueSat: string
  hueHue: string
  hueLuma: string
  lumaSat: string
  satSat: string
}

export const HUE_CURVES_DEFAULTS: HueCurvesParams = { hueSat: '', hueHue: '', hueLuma: '', lumaSat: '', satSat: '' }

const TAU = Math.PI * 2
export const FULL_CHROMA = 0.33
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function hueCurvesReference(rgb: readonly [number, number, number], params: HueCurvesParams): [number, number, number] {
  const t = {
    hueSat: shapedCurveTable(params.hueSat, 'hue'),
    hueHue: shapedCurveTable(params.hueHue, 'hue'),
    hueLuma: shapedCurveTable(params.hueLuma, 'hue'),
    lumaSat: shapedCurveTable(params.lumaSat, 'flat'),
    satSat: shapedCurveTable(params.satSat, 'flat')
  }
  const [L, a, b] = toOklab(toLinear(rgb))
  const c = Math.hypot(a, b)
  const h = c > 1e-7 ? Math.atan2(b, a) : 0
  const hx = h / TAU - Math.floor(h / TAU)
  const sat = 8 * tableValue(t.hueSat, hx) * tableValue(t.lumaSat, Math.min(1, Math.max(0, L))) * tableValue(t.satSat, Math.min(1, Math.max(0, c / FULL_CHROMA)))
  const turn = (tableValue(t.hueHue, hx) - 0.5) * TAU
  const w = smoothstep(0.02, 0.06, c)
  const l = L + (L * (0.5 + tableValue(t.hueLuma, hx)) - L) * w
  const c2 = c * sat
  return toDisplay(fromOklab([l, c2 * Math.cos(h + turn), c2 * Math.sin(h + turn)]))
}

/** A colour's place on the hue curves' x axis (0–1), for tests and the editor's strip. */
export function hueOf(rgb: readonly [number, number, number]): number {
  const [, a, b] = toOklab(toLinear(rgb))
  const h = Math.atan2(b, a)
  return h / TAU - Math.floor(h / TAU)
}

/** The display colour on the hue strip at x (0–1): OKLab at that hue, a middle lightness and chroma. */
export function hueStripColour(x: number, lightness = 0.72, chroma = 0.13): [number, number, number] {
  const h = x * TAU
  return toDisplay(fromOklab([lightness, chroma * Math.cos(h), chroma * Math.sin(h)])).map((v) => Math.min(1, Math.max(0, v))) as [number, number, number]
}
