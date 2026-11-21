import type { ParamValue } from '@engine/effects/types'
import { colourWheelsReference, WHEELS_DEFAULTS, type ColourWheelsParams } from '../../../effects/colour-wheels/reference'
import { HSL_DEFAULTS, hslSecondaryReference, pickedKey, type HslSecondaryParams } from '../../../effects/hsl-secondary/reference'
import { HUE_CURVES_DEFAULTS, hueCurvesReference, hueOf, type HueCurvesParams } from '../../../effects/hue-curves/reference'
import { effectById } from '../../../effects/registry'
import { getGpu } from '../gpu/shared'
import { Compositor, type CompositeStep, type GpuEffect } from '../playback/compositor'
import { fromHalf } from '@engine/colour/half'

/**
 * M16's effects on the GPU against their CPU references: Colour Wheels, Hue Curves and HSL
 * Secondary on 16 known colours (64 px patches, read at their centres, so HSL Secondary's
 * Denoise, Blur and Sharpen, which only change edges, can be on), a stack of all three, then
 * each effect's time on a 4K frame.
 */

type Rgb = [number, number, number]
const COLOURS: Rgb[] = [
  [230, 40, 30], [30, 200, 60], [40, 70, 220], [240, 240, 240], [20, 20, 20], [128, 128, 128],
  [200, 150, 60], [90, 30, 120], [224, 172, 140], [5, 5, 8], [255, 255, 255], [0, 0, 0],
  [60, 180, 200], [250, 120, 180], [10, 20, 60], [250, 240, 150]
].map((c) => c.map((v) => v / 255) as Rgb)

async function readAll(device: GPUDevice, texture: GPUTexture): Promise<(x: number, y: number) => number[]> {
  const row = Math.ceil((texture.width * 8) / 256) * 256
  const buffer = device.createBuffer({ size: row * texture.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, [texture.width, texture.height])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const half = new Uint16Array(buffer.getMappedRange().slice(0))
  buffer.destroy()
  return (x, y) => [0, 1, 2, 3].map((i) => fromHalf(half[(y * row) / 2 + x * 4 + i]!))
}

export async function runGradingGpuTest() {
  const { device } = await getGpu()
  const compositor = new Compositor(device)
  const checks: Array<{ name: string; error: number; limit: number; where?: string }> = []
  const fx = (id: string, params: Record<string, unknown>): GpuEffect => {
    const manifest = effectById(id)!
    const defaults = Object.fromEntries(manifest.params.map((p) => [p.id, p.default]))
    return { manifest, params: { ...defaults, ...params } as Record<string, ParamValue>, mix: 1, blend: 'normal', mask: null }
  }
  const clip = (texture: GPUTexture, width: number, height: number, effects: GpuEffect[]): CompositeStep => ({
    source: { kind: 'image', texture },
    inverse: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    width,
    height,
    rotation: 0,
    opacity: 1,
    blend: 'normal',
    colour: { undoMacDisplay: false, conversion: { kind: 'none' } },
    effects
  })

  const W = COLOURS.length * 64
  const H = 64
  compositor.resize(W, H)
  const patches = new OffscreenCanvas(W, H)
  const ctx = patches.getContext('2d')!
  COLOURS.forEach((c, i) => {
    ctx.fillStyle = `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`
    ctx.fillRect(i * 64, 0, 64, H)
  })
  const image = compositor.imageTexture(await createImageBitmap(patches))
  const check = async (name: string, effects: GpuEffect[], expected: Rgb[], limit = 0.004) => {
    const read = await readAll(device, compositor.render([clip(image, W, H, effects)], 1))
    let error = 0
    let where = ''
    COLOURS.forEach((_, i) => {
      const got = read(i * 64 + 32, 32)
      for (let k = 0; k < 3; k++) {
        const e = Math.abs(got[k]! - expected[i]![k]!)
        if (e > error) (error = e), (where = `patch ${i} channel ${k}: got ${got[k]!.toFixed(4)}, expected ${expected[i]![k]!.toFixed(4)}`)
      }
    })
    checks.push({ name, error: Math.round(error * 10000) / 10000, limit, where })
  }

  // ---- Colour Wheels.
  const wheelCases: Array<Partial<ColourWheelsParams>> = [
    {},
    { shadowsLuma: 60 },
    { midtonesLuma: -50 },
    { highlightsLuma: 40 },
    { shadowsHue: 200, shadowsAmount: 70 },
    { midtonesHue: 110, midtonesAmount: 100 },
    { highlightsHue: 300, highlightsAmount: 80, highlightsLuma: -30 },
    { shadowsHue: 20, shadowsAmount: 40, shadowsLuma: -20, midtonesHue: 160, midtonesAmount: 30, midtonesLuma: 15, highlightsHue: 345, highlightsAmount: 55, highlightsLuma: 10 }
  ]
  for (const p of wheelCases) await check(`wheels ${JSON.stringify(p)}`, [fx('colour-wheels', p)], COLOURS.map((c) => colourWheelsReference(c, { ...WHEELS_DEFAULTS, ...p })))

  // ---- Hue Curves.
  const red = hueOf(COLOURS[0]!)
  const curveCases: Array<Partial<HueCurvesParams>> = [
    {},
    { hueSat: `${(red - 0.06).toFixed(4)},0.5 ${red.toFixed(4)},0 ${(red + 0.06).toFixed(4)},0.5` },
    { hueHue: '0.1,0.6 0.4,0.45 0.75,0.55' },
    { hueLuma: '0.2,0.8 0.7,0.3' },
    { lumaSat: '0,0.9 0.5,0.5 1,0.2' },
    { satSat: '0,0.5 0.6,0.75 1,0.3' },
    { hueSat: '0.05,0.7 0.55,0.3', hueHue: '0.3,0.55', hueLuma: '0.6,0.6 0.9,0.45', lumaSat: '0.2,0.6 0.8,0.4', satSat: '0.5,0.65' }
  ]
  for (const p of curveCases) await check(`hue curves ${JSON.stringify(p)}`, [fx('hue-curves', p)], COLOURS.map((c) => hueCurvesReference(c, { ...HUE_CURVES_DEFAULTS, ...p })))

  // ---- HSL Secondary: keys picked from patches, corrections, Show Mask, Invert; refine on (only edges change).
  const pick = (i: number) => pickedKey(COLOURS[i]!, {}) as Partial<HslSecondaryParams>
  const hslCases: Array<Partial<HslSecondaryParams> & { denoise?: number; blur?: number; sharpen?: number }> = [
    {},
    { ...pick(0), saturation: 0 },
    { ...pick(2), temperature: 60, tint: -30, contrast: 40 },
    { ...pick(8), wheelHue: 120, wheelAmount: 80, saturation: 140 },
    { ...pick(12), saturation: 0, invert: true },
    { ...pick(1), showMask: 'whiteBlack' },
    { ...pick(13), showMask: 'colourGrey', saturation: 180 },
    { ...pick(6), showMask: 'colourBlack', contrast: -50 },
    { hueOn: false, satOn: false, lumLow: 30, lumHigh: 70, lumSoft: 20, temperature: -50, saturation: 60 },
    { ...pick(0), saturation: 0, denoise: 60, blur: 6, sharpen: 50 }
  ]
  for (const p of hslCases) await check(`hsl ${JSON.stringify(p)}`, [fx('hsl-secondary', p)], COLOURS.map((c) => hslSecondaryReference(c, { ...HSL_DEFAULTS, ...p })))

  // ---- All three, one after another.
  const w = { shadowsHue: 200, shadowsAmount: 30, highlightsLuma: 10 }
  const hc = { hueSat: '0.3,0.7 0.8,0.4' }
  const hs = { ...pick(8), wheelHue: 60, wheelAmount: 40 }
  await check(
    'stack wheels → hue curves → hsl',
    [fx('colour-wheels', w), fx('hue-curves', hc), fx('hsl-secondary', hs)],
    COLOURS.map((c) => hslSecondaryReference(hueCurvesReference(colourWheelsReference(c, { ...WHEELS_DEFAULTS, ...w }), { ...HUE_CURVES_DEFAULTS, ...hc }), { ...HSL_DEFAULTS, ...hs }))
  )
  image.destroy()

  // ---- Speed: each alone on a 4K frame (the GPU's time, 20 frames each).
  compositor.resize(3840, 2160)
  const big = new OffscreenCanvas(3840, 2160)
  const bctx = big.getContext('2d')!
  const gradient = bctx.createLinearGradient(0, 0, 3840, 2160)
  gradient.addColorStop(0, '#203050')
  gradient.addColorStop(0.5, '#e0a070')
  gradient.addColorStop(1, '#40c0a0')
  bctx.fillStyle = gradient
  bctx.fillRect(0, 0, 3840, 2160)
  const frame4k = compositor.imageTexture(await createImageBitmap(big))
  const timing: Record<string, number> = {}
  const speedCases: Array<[string, GpuEffect[]]> = [
    ['no effect', []],
    ['colour wheels', [fx('colour-wheels', wheelCases[7]!)]],
    ['hue curves', [fx('hue-curves', curveCases[6]!)]],
    ['hsl secondary', [fx('hsl-secondary', { ...pick(8), saturation: 120 })]],
    ['hsl secondary, denoise 100, blur 40 px, sharpen', [fx('hsl-secondary', { ...pick(8), saturation: 120, denoise: 100, blur: 40, sharpen: 60 })]]
  ]
  for (const [name, effects] of speedCases) {
    compositor.render([clip(frame4k, 3840, 2160, effects)], 1)
    await device.queue.onSubmittedWorkDone()
    const start = performance.now()
    for (let i = 0; i < 20; i++) compositor.render([clip(frame4k, 3840, 2160, effects)], 1)
    await device.queue.onSubmittedWorkDone()
    timing[name] = Math.round(((performance.now() - start) / 20) * 100) / 100
  }
  frame4k.destroy()
  compositor.destroy()
  const failed = checks.filter((c) => !(c.error <= c.limit))
  return { verdict: failed.length === 0 ? 'pass' : 'fail', checked: checks.length, failed, worst: Math.max(...checks.map((c) => c.error)), msPer4kFrame: timing, checks }
}
