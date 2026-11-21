/** The CPU version of shader.wgsl, for tests and the wheel control: display R'G'B' in, display out. */
export interface ColourWheelsParams {
  shadowsHue: number
  shadowsAmount: number
  shadowsLuma: number
  midtonesHue: number
  midtonesAmount: number
  midtonesLuma: number
  highlightsHue: number
  highlightsAmount: number
  highlightsLuma: number
}

export const WHEELS_DEFAULTS: ColourWheelsParams = { shadowsHue: 0, shadowsAmount: 0, shadowsLuma: 0, midtonesHue: 0, midtonesAmount: 0, midtonesLuma: 0, highlightsHue: 0, highlightsAmount: 0, highlightsLuma: 0 }

const LIFT_COLOUR = 0.2
const LIFT_LUMA = 0.25
const GAMMA_COLOUR = 0.6
const GAMMA_LUMA = 0.8
const GAIN_COLOUR = 0.5
const GAIN_LUMA = 1.0

type Rgb = [number, number, number]

/** The colour for a hue on the wheel (degrees clockwise from the top: Cb to the right, Cr up), no luma, strongest channel 1. */
export function wheelColour(hueDeg: number): Rgb {
  const t = (hueDeg * Math.PI) / 180
  const cb = Math.sin(t)
  const cr = Math.cos(t)
  const d: Rgb = [1.5748 * cr, -0.18732427 * cb - 0.46812427 * cr, 1.8556 * cb]
  const m = Math.max(...d.map(Math.abs))
  return d.map((v) => v / m) as Rgb
}

export function colourWheelsReference(rgb: readonly [number, number, number], p: ColourWheelsParams): Rgb {
  const ws = wheelColour(p.shadowsHue)
  const wm = wheelColour(p.midtonesHue)
  const wh = wheelColour(p.highlightsHue)
  return rgb.map((x, i) => {
    const lift = LIFT_COLOUR * (p.shadowsAmount / 100) * ws[i]! + (LIFT_LUMA * p.shadowsLuma) / 100
    const gammaStops = GAMMA_COLOUR * (p.midtonesAmount / 100) * wm[i]! + (GAMMA_LUMA * p.midtonesLuma) / 100
    const gain = Math.pow(2, GAIN_COLOUR * (p.highlightsAmount / 100) * wh[i]! + (GAIN_LUMA * p.highlightsLuma) / 100)
    const y = gain * (x + lift * (1 - x))
    return y > 0 ? Math.pow(y, Math.pow(2, -gammaStops)) : 0
  }) as Rgb
}
