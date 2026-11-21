import { describe, expect, it } from 'vitest'
import { colourWheelsReference, WHEELS_DEFAULTS, wheelColour } from '../../effects/colour-wheels/reference'
import { HSL_DEFAULTS, hslKeyReference, hslOf, hslSecondaryReference, pickedKey, type HslSecondaryParams } from '../../effects/hsl-secondary/reference'
import { HUE_CURVES_DEFAULTS, hueCurvesReference, hueOf } from '../../effects/hue-curves/reference'
import { effectById } from '../../effects/registry'
import { toLinear, toOklab } from './colour-spaces'
import { FLAT_CURVE, parseShapedCurve, shapedCurve, shapedCurveTable } from './curves'
import { sanitiseValue } from './params'

type Rgb = [number, number, number]
const COLOURS: Rgb[] = [
  [230, 40, 30], [30, 200, 60], [40, 70, 220], [240, 240, 240], [20, 20, 20], [128, 128, 128],
  [200, 150, 60], [90, 30, 120], [224, 172, 140], [5, 5, 8], [255, 255, 255], [0, 0, 0]
].map((c) => c.map((v) => v / 255) as Rgb)
const worst = (a: Rgb[], b: Rgb[]) => Math.max(...a.flatMap((c, i) => c.map((v, k) => Math.abs(v - b[i]![k]!))))
const lab = (c: readonly number[]) => toOklab(toLinear(c))
const chroma = (c: readonly number[]) => Math.hypot(lab(c)[1], lab(c)[2])
const luma709 = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
const red = COLOURS[0]!
const green = COLOURS[1]!
const blue = COLOURS[2]!

describe('curve shapes (M16)', () => {
  it('flat and hue curves: nothing is a level at 0.5; one point a level through it; hue x stays under 1', () => {
    expect(parseShapedCurve(FLAT_CURVE, 'hue')).toEqual([])
    expect(parseShapedCurve('0.2,0.8', 'flat')).toEqual([[0.2, 0.8]])
    expect(parseShapedCurve('0.2,0.8 1,0.5', 'hue')).toBeNull()
    expect(parseShapedCurve('0.2,0.8 1,0.5', 'flat')).toEqual([[0.2, 0.8], [1, 0.5]])
    expect(parseShapedCurve('', 'tone')).toBeNull()
    expect([...shapedCurveTable('', 'hue')].every((v) => v === 0.5)).toBe(true)
    expect([...shapedCurveTable('0.3,0.7', 'flat')].every((v) => Math.abs(v - 0.7) < 1e-7)).toBe(true)
    expect(sanitiseValue(effectById('hue-curves')!.params[0]!, 'nonsense', { width: 10, height: 10 })).toBe(FLAT_CURVE)
  })

  it('a hue curve wraps: smooth across 0 and 1, the same at both', () => {
    const points = parseShapedCurve('0.05,0.9 0.5,0.5 0.95,0.5', 'hue')!
    const f = shapedCurve(points, 'hue')
    expect(f(0)).toBeCloseTo(f(1), 9)
    // Through its points, and the bump at 0.05 reaches back past 0 (to 0.95's side).
    expect(f(0.05)).toBeCloseTo(0.9, 9)
    expect(f(0.99)).toBeGreaterThan(0.5)
    const slope = (x: number) => (f(x + 1e-4) - f(x - 1e-4)) / 2e-4
    expect(slope(1e-3)).toBeCloseTo(slope(1 - 1e-3), 1)
  })
})

describe('Hue Curves (M16)', () => {
  const at = (x: number, y: number) => `${x},${y}`
  it('untouched, changes nothing', () => {
    expect(worst(COLOURS.map((c) => hueCurvesReference(c, HUE_CURVES_DEFAULTS)), COLOURS)).toBeLessThan(1e-6)
  })

  it('Hue vs Sat at red’s hue, down to the bottom, turns red grey and leaves blue be; lightness kept', () => {
    const h = hueOf(red)
    const out = hueCurvesReference(red, { ...HUE_CURVES_DEFAULTS, hueSat: at(h, 0) })
    expect(chroma(out)).toBeLessThan(1e-4)
    expect(lab(out)[0]).toBeCloseTo(lab(red)[0], 6)
    // A single point is a level everywhere, so blue loses its colour too; two points keep it local.
    const local = `${Math.max(0, h - 0.08)},0.5 ${h},0 ${Math.min(0.99, h + 0.08)},0.5`
    const both = [red, blue].map((c) => hueCurvesReference(c, { ...HUE_CURVES_DEFAULTS, hueSat: local }))
    // (The table is read between its samples: within a 400th of red’s chroma.)
    expect(chroma(both[0]!)).toBeLessThan(chroma(red) / 400)
    expect(Math.abs(chroma(both[1]!) - chroma(blue))).toBeLessThan(1e-3)
  })

  it('Hue vs Hue turns a hue by up to half the wheel, keeping lightness and chroma', () => {
    const h = hueOf(green)
    const out = hueCurvesReference(green, { ...HUE_CURVES_DEFAULTS, hueHue: at(h, 0.5 + 1 / 12) })
    // A twelfth of the way up: 1/12 of a turn × 2 = 30°.
    const turned = hueOf(out) - h
    expect(turned).toBeCloseTo(1 / 12, 3)
    expect(lab(out)[0]).toBeCloseTo(lab(green)[0], 3)
    expect(chroma(out)).toBeCloseTo(chroma(green), 2)
  })

  it('Hue vs Luma brightens a hue by up to half and leaves greys as they are', () => {
    const out = [red, COLOURS[5]!].map((c) => hueCurvesReference(c, { ...HUE_CURVES_DEFAULTS, hueLuma: at(0.5, 1) }))
    expect(lab(out[0]!)[0] / lab(red)[0]).toBeCloseTo(1.5, 3)
    expect(worst([out[1]!], [COLOURS[5]!])).toBeLessThan(1e-6)
  })

  it('Luma vs Sat and Sat vs Sat scale chroma by where a colour sits', () => {
    const dark = COLOURS[7]!
    const lumaSat = hueCurvesReference(dark, { ...HUE_CURVES_DEFAULTS, lumaSat: '0,1 0.6,1 0.8,0.5 1,0.5' })
    expect(chroma(lumaSat) / chroma(dark)).toBeCloseTo(2, 2)
    const satSat = hueCurvesReference(red, { ...HUE_CURVES_DEFAULTS, satSat: at(0.5, 0.25) })
    expect(chroma(satSat) / chroma(red)).toBeCloseTo(0.5, 2)
  })
})

describe('Colour Wheels (M16)', () => {
  it('untouched, changes nothing', () => {
    expect(worst(COLOURS.map((c) => colourWheelsReference(c, WHEELS_DEFAULTS)), COLOURS)).toBeLessThan(1e-9)
  })

  it('luminance: shadows lift black (white stays), highlights raise white (black stays), midtones the middle (both stay)', () => {
    const run = (p: Partial<typeof WHEELS_DEFAULTS>) => [0, 0.5, 1].map((v) => colourWheelsReference([v, v, v], { ...WHEELS_DEFAULTS, ...p })[0])
    expect(run({ shadowsLuma: 100 })).toEqual([0.25, 0.625, 1])
    expect(run({ highlightsLuma: 100 })).toEqual([0, 1, 2])
    const mid = run({ midtonesLuma: 100 })
    expect(mid[0]).toBe(0)
    expect(mid[2]).toBe(1)
    expect(mid[1]).toBeCloseTo(Math.pow(0.5, 2 ** -0.8), 9)
  })

  it('a push points the way the vectorscope shows that hue, and doesn’t change luma', () => {
    // The vectorscope's angle of pure red, clockwise from the top (Cb right, Cr up).
    const cb = -0.1146 * 1 + -0.3854 * 0 + 0.5 * 0
    const cr = 0.5 * 1
    const angle = (Math.atan2(cb, cr) * 180) / Math.PI
    const w = wheelColour(angle)
    expect(w[0]).toBe(1)
    expect(w[1]).toBeLessThan(0)
    for (let h = 0; h < 360; h += 30) expect(Math.abs(luma709(wheelColour(h)))).toBeLessThan(1e-6)
    const lifted = colourWheelsReference([0, 0, 0], { ...WHEELS_DEFAULTS, shadowsHue: angle, shadowsAmount: 100 })
    expect(lifted[0]).toBeCloseTo(0.2, 9)
  })
})

describe('HSL Secondary (M16)', () => {
  const picked = (c: Rgb): HslSecondaryParams => ({ ...HSL_DEFAULTS, ...(pickedKey(c, {}) as Partial<HslSecondaryParams>) })

  it('untouched correction changes nothing, whatever the key picks', () => {
    expect(worst(COLOURS.map((c) => hslSecondaryReference(c, HSL_DEFAULTS)), COLOURS)).toBeLessThan(1e-6)
  })

  it('Pick Colour keys the colour picked, not others, and not greys', () => {
    const p = picked(red)
    expect(hslKeyReference(red, p)).toBe(1)
    expect(hslKeyReference(blue, p)).toBe(0)
    expect(hslKeyReference(green, p)).toBe(0)
    expect(hslKeyReference(COLOURS[5]!, p)).toBe(0)
    expect(hslOf(red).hue).toBeCloseTo(p.hueCentre as number, 0)
  })

  it('corrects only what it keys (or the rest, inverted), and shows the key', () => {
    const p = { ...picked(blue), saturation: 0 }
    const [b, r] = [blue, red].map((c) => hslSecondaryReference(c, p))
    expect(chroma(b!)).toBeLessThan(1e-4)
    expect(worst([r!], [red])).toBeLessThan(1e-9)
    const inverted = [blue, red].map((c) => hslSecondaryReference(c, { ...p, invert: true }))
    expect(worst([inverted[0]!], [blue])).toBeLessThan(1e-9)
    expect(chroma(inverted[1]!)).toBeLessThan(1e-4)
    const shown = [blue, red].map((c) => hslSecondaryReference(c, { ...p, showMask: 'whiteBlack' }))
    expect(shown.map((c) => c[0])).toEqual([1, 0])
    const onGrey = hslSecondaryReference(red, { ...p, showMask: 'colourGrey' })
    expect(onGrey[0]).toBeCloseTo(0.5, 6)
  })

  it('the key’s soft edges fade smoothly', () => {
    const p: HslSecondaryParams = { ...HSL_DEFAULTS, hueOn: false, satOn: false, lumLow: 40, lumHigh: 60, lumSoft: 20 }
    const keyAt = (v: number) => hslKeyReference([v, v, v], p)
    const values = Array.from({ length: 21 }, (_, i) => keyAt(i / 20))
    expect(Math.max(...values)).toBe(1)
    expect(values[0]).toBe(0)
    expect(values.some((v) => v > 0.05 && v < 0.95)).toBe(true)
  })
})
