import { fromOklab, toDisplay, toLinear, toOklab } from '../../engine/effects/colour-spaces'
import type { ParamValue } from '../../engine/effects/types'
import { temperatureLog2, TINT_STOPS } from '../basic-correction/maths'
import { wheelColour } from '../colour-wheels/reference'

/** The CPU version of HSL Secondary, for a flat colour (Sharpen, Denoise and Blur change only edges): display R'G'B' in, display out. */
export interface HslSecondaryParams {
  hueOn: boolean
  hueCentre: number
  hueRange: number
  hueSoft: number
  satOn: boolean
  satLow: number
  satHigh: number
  satSoft: number
  lumOn: boolean
  lumLow: number
  lumHigh: number
  lumSoft: number
  showMask: 'off' | 'colourGrey' | 'colourBlack' | 'whiteBlack'
  invert: boolean
  wheelHue: number
  wheelAmount: number
  temperature: number
  tint: number
  contrast: number
  saturation: number
}

export const HSL_DEFAULTS: HslSecondaryParams = {
  hueOn: true, hueCentre: 30, hueRange: 30, hueSoft: 20, satOn: true, satLow: 10, satHigh: 100, satSoft: 10, lumOn: true, lumLow: 0, lumHigh: 100, lumSoft: 10,
  showMask: 'off', invert: false, wheelHue: 0, wheelAmount: 0, temperature: 0, tint: 0, contrast: 0, saturation: 100
}

type Rgb = [number, number, number]
export const FULL_CHROMA = 0.33
const WHEEL_STOPS = 0.5
const MASK_GREY = 0.18946457
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const band = (x: number, low: number, high: number, soft: number) => {
  const s = Math.max(soft, 1e-3)
  return smoothstep(low - s, low, x) * (1 - smoothstep(high, high + s, x))
}

/** The hue (degrees, 0–360), saturation and lightness (0–100) the key reads from a display colour. */
export function hslOf(rgb: readonly number[]): { hue: number; sat: number; light: number; chroma: number } {
  const [L, a, b] = toOklab(toLinear(rgb).map((v) => Math.max(0, v)))
  const chroma = Math.hypot(a, b)
  const h = (Math.atan2(b, a) * 180) / Math.PI
  return { hue: h - 360 * Math.floor(h / 360), sat: Math.min(1, Math.max(0, chroma / FULL_CHROMA)) * 100, light: Math.min(1, Math.max(0, L)) * 100, chroma }
}

/** How much of a display colour the key picks (0–1). */
export function hslKeyReference(rgb: readonly number[], p: HslSecondaryParams): number {
  const { hue, sat, light, chroma } = hslOf(rgb)
  let k = 1
  if (p.hueOn) {
    let d = Math.abs(hue - p.hueCentre)
    d -= 360 * Math.floor(d / 360)
    d = Math.min(d, 360 - d)
    k *= 1 - smoothstep(p.hueRange, p.hueRange + Math.max(p.hueSoft, 1e-3), d)
    k *= smoothstep(0.005, 0.025, chroma)
  }
  if (p.satOn) k *= band(sat, p.satLow, p.satHigh, p.satSoft)
  if (p.lumOn) k *= band(light, p.lumLow, p.lumHigh, p.lumSoft)
  return k
}

/** The correction on its own (linear light in and out). */
export function hslCorrectLinear(lin0: readonly number[], p: HslSecondaryParams): Rgb {
  const t = temperatureLog2(p.temperature)
  const g = (p.tint / 100) * TINT_STOPS
  const w = wheelColour(p.wheelHue)
  const tintStops = [g / 3, (-2 * g) / 3, g / 3]
  let gains = t.map((v, i) => 2 ** (v + tintStops[i]! + WHEEL_STOPS * (p.wheelAmount / 100) * w[i]!))
  const luma = 0.2126 * gains[0]! + 0.7152 * gains[1]! + 0.0722 * gains[2]!
  gains = gains.map((v) => v / luma)
  const [L, a, b] = toOklab(lin0.map((v, i) => Math.max(0, v) * gains[i]!))
  const k = 2 ** (p.contrast / 100)
  const l0 = Math.min(1, Math.max(0, L))
  const pp = (x: number, y: number) => (x <= 0 ? 0 : Math.pow(x, y))
  let l = l0 < 0.5 ? 0.5 * pp(2 * l0, k) : 1 - 0.5 * pp(2 * (1 - l0), k)
  l += Math.max(L - 1, 0)
  const f = L > 1e-6 ? Math.min(4, Math.max(0, l / L)) : 1
  const s = p.saturation / 100
  return fromOklab([l, a * f * s, b * f * s]).map((v) => Math.max(0, v)) as Rgb
}

export function hslSecondaryReference(rgb: readonly [number, number, number], p: HslSecondaryParams): Rgb {
  const lin = toLinear(rgb)
  let key = Math.min(1, Math.max(0, hslKeyReference(rgb, p)))
  if (p.invert) key = 1 - key
  const corrected = hslCorrectLinear(lin, p)
  let out: number[]
  if (p.showMask === 'colourGrey') out = corrected.map((c) => MASK_GREY + (c - MASK_GREY) * key)
  else if (p.showMask === 'colourBlack') out = corrected.map((c) => c * key)
  else if (p.showMask === 'whiteBlack') out = [0, 0, 0].map(() => Math.pow(key, 2.4))
  else out = lin.map((v, i) => v + (corrected[i]! - v) * key)
  return toDisplay(out)
}

/** Pick Colour: the key centred on a colour from the picture (display R'G'B'), its ranges a little either side. */
export function pickedKey(rgb: readonly number[], _params: Record<string, ParamValue>): Record<string, ParamValue> {
  const { hue, sat, light } = hslOf(rgb)
  const r1 = (v: number) => Math.round(v * 10) / 10
  return {
    hueOn: true,
    hueCentre: r1(hue),
    hueRange: 15,
    hueSoft: 20,
    satOn: true,
    satLow: r1(Math.max(0, sat - 25)),
    satHigh: r1(Math.min(100, sat + 25)),
    satSoft: 10,
    lumOn: true,
    lumLow: r1(Math.max(0, light - 30)),
    lumHigh: r1(Math.min(100, light + 30)),
    lumSoft: 10
  }
}
