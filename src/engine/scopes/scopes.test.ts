import { describe, expect, it } from 'vitest'
import { chromaOf, histogram, TARGETS, vectorPlace, vectorscope, waveform, WAVE_HIGH, WAVE_LOW, type ScopeImage } from './scopes'

/** Four flat patches side by side: 75% red, 75% green, 75% blue and 50% grey, 40 × 10 pixels each. */
function patches(): ScopeImage {
  const colours = [[0.75, 0, 0], [0, 0.75, 0], [0, 0, 0.75], [0.5, 0.5, 0.5]]
  const width = 160
  const height = 10
  const rgb = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgb.set(colours[Math.floor(x / 40)]!, (y * width + x) * 3)
  return { width, height, rgb }
}

const levelAt = (v: number, levels: number) => Math.round(((v - WAVE_LOW) / (WAVE_HIGH - WAVE_LOW)) * (levels - 1))

describe('colour scopes (M16)', () => {
  it('the luma waveform puts each patch at its luma, in its columns', () => {
    const [wave] = waveform(patches(), 'luma', 16, 121)
    const peak = (col: number) => {
      let best = 0
      for (let l = 0; l < wave!.levels; l++) if (wave!.counts[col * wave!.levels + l]! > wave!.counts[col * wave!.levels + best]!) best = l
      return best
    }
    // 121 levels: one per percent from −10 to 110.
    expect([peak(1), peak(5), peak(9), peak(13)]).toEqual([0.75 * 0.2126, 0.75 * 0.7152, 0.75 * 0.0722, 0.5].map((v) => levelAt(v, 121)))
    expect(wave!.counts.reduce((a, b) => a + b, 0)).toBe(1600)
  })

  it('RGB waveform and histogram count each channel', () => {
    const [r, g] = waveform(patches(), 'rgb', 4, 121)
    expect(r!.counts[0 * 121 + levelAt(0.75, 121)]).toBe(400)
    expect(g!.counts[0 * 121 + levelAt(0, 121)]).toBe(400)
    const h = histogram(patches())
    expect(h.r[Math.round(0.75 * 255)]).toBe(400)
    expect(h.r[0]).toBe(800)
    expect(h.luma[Math.round(0.5 * 255)]).toBe(400)
  })

  it('the vectorscope puts 75% primaries on their targets, and grey in the middle', () => {
    const v = vectorscope(patches(), 256)
    const at = (x: number, y: number) => v.counts[Math.round(y) * 256 + Math.round(x)]
    for (const label of ['R', 'G', 'B']) {
      const t = TARGETS.find((x) => x.label === label)!
      expect(at(...vectorPlace(t.chroma[0], t.chroma[1], 256))).toBe(400)
    }
    expect(at(128, 128)).toBe(400)
    // Red is up and a little left; blue to the right.
    expect(chromaOf(0.75, 0, 0)[1]).toBeGreaterThan(0.3)
    expect(chromaOf(0, 0, 0.75)[0]).toBeGreaterThan(0.3)
  })
})
