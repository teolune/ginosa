import { describe, expect, it } from 'vitest'
import { echoReference, type EchoState } from '../../effects/echo/reference'
import { glowReference } from '../../effects/glow/reference'
import { pixelSortReference } from '../../effects/pixel-sort/reference'
import { MAX_RUN, sortLayout } from '../../effects/pixel-sort/size'
import { effectById } from '../../effects/registry'
import { rgbSplitReference } from '../../effects/rgb-split/reference'
import { shakeReference } from '../../effects/shake/reference'
import { hash4, uniform01, type RefImage } from '../../effects/shared/reference'
import { strobeOn } from '../../effects/strobe/reference'
import { vhsReference } from '../../effects/vhs/reference'
import { defaultParams } from './params'
import type { EffectClock, ParamValue } from './types'

/** M19 part 2's effects: that they do what they say (the GPU test, vfxgpu, checks the GPU does the same). */
const make = (width: number, height: number, at: (x: number, y: number) => number[]): RefImage => {
  const rgba = new Float32Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([...at(x, y), 1], (y * width + x) * 4)
  return { width, height, rgba }
}
const params = (id: string, changes: Record<string, ParamValue>) => ({ ...defaultParams(effectById(id)!, { width: 64, height: 36 }), ...changes })
const clock = (frame: number, bpm = 128, fps = 25): EffectClock => ({ frame, beat: (frame * bpm) / 60 / fps, beatsPerFrame: bpm / 60 / fps, beatsPerBar: 4 })
const luma = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
const noise = make(24, 90, (x, y) => [0, 1, 2].map((k) => uniform01(hash4(x, y, k, 5))))

describe('Pixel Sort', () => {
  it('puts each streak in order, brightest at the end you choose, with the colours it had', () => {
    for (const direction of ['down', 'up'] as const) {
      const at = pixelSortReference(noise, params('pixel-sort', { streak: 100, low: 0, high: 100, ragged: 0, thickness: 1, direction }))
      let turns = 0
      for (let x = 0; x < 24; x++) {
        const column = Array.from({ length: 90 }, (_, y) => luma(at(x, y)))
        // One streak a column, or two where its random start cuts it.
        const steps = column.slice(1).map((v, y) => (v - column[y]!) * (direction === 'down' ? 1 : -1))
        const back = steps.filter((d) => d < -0.02).length
        expect(back).toBeLessThanOrEqual(1)
        turns += back
        const mean = (f: (y: number) => number) => Array.from({ length: 90 }, (_, y) => f(y)).reduce((a, b) => a + b, 0) / 90
        expect(Math.abs(mean((y) => column[y]!) - mean((y) => luma([0, 1, 2].map((k) => noise.rgba[(y * 24 + x) * 4 + k]!))))).toBeLessThan(0.02)
      }
      expect(turns).toBeGreaterThan(0)
    }
  })

  it('leaves what’s outside Darkest and Brightest exactly where it was', () => {
    const at = pixelSortReference(noise, params('pixel-sort', { streak: 60, low: 40, high: 70, thickness: 1 }))
    for (let y = 0; y < 90; y += 3)
      for (let x = 0; x < 24; x++) {
        const c = [0, 1, 2].map((k) => noise.rgba[(y * 24 + x) * 4 + k]!)
        if (luma(c) < 0.4 || luma(c) > 0.7) expect(at(x, y).slice(0, 3)).toEqual(c)
      }
  })

  it('never sorts more than it can afford, at any size and length', () => {
    for (const size of [{ width: 1920, height: 1080 }, { width: 3840, height: 2160 }, { width: 1080, height: 1920 }, { width: 8192, height: 4320 }])
      for (const direction of ['down', 'right'])
        for (let streak = 1; streak <= 100; streak++) expect(sortLayout(size, { streak, direction, thickness: 1.5 })!.run).toBeLessThanOrEqual(MAX_RUN)
    expect(sortLayout({ width: 1920, height: 1080 }, { streak: 0 })).toBeNull()
  })
})

describe('Strobe and Echo in time', () => {
  it('Strobe flashes once a note, for at least a frame, at tempos that don’t fit the frames', () => {
    for (const bpm of [97.3, 120, 128, 150])
      for (const hold of [0, 50]) {
        const on = Array.from({ length: 500 }, (_, n) => strobeOn(params('strobe', { note: '1/4', hold }), clock(n, bpm)))
        const flashes = on.filter((v, n) => v && !on[n - 1]).length
        expect(Math.abs(flashes - (500 / 25) * (bpm / 60))).toBeLessThanOrEqual(1)
        if (hold === 0) expect(on.filter(Boolean).length).toBeLessThanOrEqual(flashes * 2)
      }
  })

  it('Echo makes one copy a note, and copies fade to nothing', () => {
    const dot = (n: number) => make(40, 4, (x) => (x === n ? [1, 1, 1] : [0, 0, 0]))
    let state: EchoState = null
    const p = params('echo', { timing: 'beat', note: '1/4', last: 50, amount: 100 })
    let row: number[] = []
    for (let n = 0; n < 40; n++) {
      const next = echoReference(dot(n), state, n, p, clock(n, 120))
      state = next.state
      row = Array.from({ length: 40 }, (_, x) => next.at(x, 1)[0])
    }
    // 120 BPM at 25 fps: a beat every 12.5 frames. Copies at 0, 13 (or 12), 25 and 38 (or 37), each half the one after.
    const copies = row.flatMap((v, x) => (v > 0.01 && x !== 39 ? [[x, Math.round(v * 1000) / 1000]] : []))
    expect(copies.map((c) => c[1])).toEqual([0.125, 0.25, 0.5, 1])
    expect(copies[1]![0]! - copies[0]![0]!).toBeGreaterThanOrEqual(12)
    expect(copies[3]![0]! - copies[1]![0]!).toBe(25)
  })
})

describe('Shake, RGB Split, Glow and VHS', () => {
  const bar = make(80, 45, (x) => (x >= 38 && x < 42 ? [1, 1, 1] : [0, 0, 0]))
  const where = (at: (x: number, y: number) => number[], k: number) => {
    let [sum, total] = [0, 0]
    for (let x = 0; x < 80; x++) {
      const v = at(x, 22)[k]!
      sum += v * x
      total += v
    }
    return sum / total
  }

  it('Jerky holds its place for as many frames as it says; Smooth never jumps', () => {
    const place = (style: string, n: number) => where(shakeReference(bar, params('shake', { amount: 20, rotation: 0, every: 4, blur: 0, style, direction: 'sideways' }), clock(n)), 0)
    const jerky = Array.from({ length: 16 }, (_, n) => place('jerky', n))
    for (let n = 0; n < 16; n++) expect(jerky[n]).toBeCloseTo(jerky[n - (n % 4)]!, 5)
    expect(new Set([0, 4, 8, 12].map((n) => jerky[n]!.toFixed(2))).size).toBe(4)
    const smooth = Array.from({ length: 16 }, (_, n) => place('smooth', n))
    // The two pass through the same places, Smooth over four frames.
    for (const n of [0, 4, 8, 12]) expect(smooth[n]).toBeCloseTo(jerky[n]!, 5)
    const biggest = (v: number[]) => Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]!)))
    expect(biggest(smooth)).toBeLessThan(biggest(jerky) * 0.75)
  })

  it('RGB Split moves red one way and blue the other by Amount, and leaves green', () => {
    const at = rgbSplitReference(bar, params('rgb-split', { amount: 10 }))
    expect(where(at, 0) - where(at, 1)).toBeCloseTo(4.5, 3)
    expect(where(at, 2) - where(at, 1)).toBeCloseTo(-4.5, 3)
    expect(where(at, 1)).toBeCloseTo(39.5, 3)
  })

  it('Glow only ever adds light, and nothing dimmer than its threshold glows', () => {
    const at = glowReference(bar, params('glow', { amount: 100 }))
    for (let x = 0; x < 80; x++) expect(at(x, 20)[1]).toBeGreaterThanOrEqual(bar.rgba[(20 * 80 + x) * 4 + 1]! - 1e-9)
    expect(at(34, 20)[1]).toBeGreaterThan(at(20, 20)[1])
    const dim = make(80, 45, (x) => (x > 40 ? [0.4, 0.4, 0.4] : [0, 0, 0]))
    expect(glowReference(dim, params('glow', { amount: 100, threshold: 60 }))(20, 20)[1]).toBeCloseTo(0, 6)
  })

  it('VHS is the same every time for a frame, different on the next, and leaves the picture alone at 0', () => {
    const p = params('vhs', { wobble: 80, noise: 80 })
    const line = (n: number) => Array.from({ length: 80 }, (_, x) => vhsReference(bar, p, clock(n))(x, 9)[0])
    expect(line(3)).toEqual(line(3))
    expect(line(3)).not.toEqual(line(4))
    const off = vhsReference(bar, { ...p, wobble: 0, tracking: 0, bleed: 0, soft: 0, noise: 0, fade: 0, scanlines: 0, curve: 0 }, clock(3))
    expect(off(40, 9)).toEqual([1, 1, 1, 1])
  })
})
