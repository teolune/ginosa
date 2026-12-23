import { describe, expect, it } from 'vitest'
import { blurReference } from '../../effects/blur/reference'
import { blurReduce, blurSigma, blurSize } from '../../effects/blur/size'
import { toLinear } from './colour-spaces'

/** A smooth grey picture with a hard bright square in it. */
function picture(W: number, H: number) {
  const rgba = new Float32Array(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = x > W * 0.4 && x < W * 0.6 && y > H * 0.3 && y < H * 0.7 ? 0.9 : 0.2 + (0.2 * x) / W
      rgba.set([v, v * 0.8, v * 0.5, 1], (y * W + x) * 4)
    }
  return { width: W, height: H, rgba }
}

/** A Gaussian worked out directly, one pixel at a time (no shortcuts), red channel in linear light. */
function direct(image: ReturnType<typeof picture>, sigma: number, x: number, y: number): number {
  const reach = Math.ceil(sigma * 4)
  let sum = 0
  let weights = 0
  for (let j = -reach; j <= reach; j++)
    for (let i = -reach; i <= reach; i++) {
      const w = Math.exp(-(i * i + j * j) / (2 * sigma * sigma))
      const px = Math.min(image.width - 1, Math.max(0, x + i))
      const py = Math.min(image.height - 1, Math.max(0, y + j))
      sum += w * toLinear([image.rgba[(py * image.width + px) * 4]!])[0]
      weights += w
    }
  return sum / weights
}

describe('Blur (M19)', () => {
  it('is a true Gaussian, also when it works on a smaller picture', () => {
    const image = picture(160, 90)
    for (const amount of [8, 30, 60, 90]) {
      const sigma = blurSigma(image, { amount })
      const at = blurReference(image, { amount, direction: 'both' })
      for (const [x, y] of [[80, 45], [64, 27], [60, 50], [100, 62], [3, 3], [159, 89]] as const) expect(Math.abs(toLinear([at(x, y)[0]])[0] - direct(image, sigma, x, y)), `${amount}% at ${x}, ${y}`).toBeLessThan(0.012)
    }
  })

  it('looks the same at any size, and is off at 0', () => {
    expect(blurSigma({ width: 3840, height: 2160 }, { amount: 10 }) / 2160).toBeCloseTo(blurSigma({ width: 960, height: 540 }, { amount: 10 }) / 540, 9)
    expect(blurReduce({ width: 1920, height: 1080 }, { amount: 0 })).toBeNull()
    expect(blurSize({ width: 1920, height: 1080 }, { amount: 0 })).toEqual({ width: 1, height: 1 })
    const image = picture(40, 24)
    expect(blurReference(image, { amount: 0 })(20, 12)[0]).toBeCloseTo(image.rgba[(12 * 40 + 20) * 4]!, 6)
  })

  it('goes smaller for bigger blurs, only the ways it blurs, and in few sizes', () => {
    const hd = { width: 1920, height: 1080 }
    expect(blurReduce(hd, { amount: 1 })).toEqual({ x: 1, y: 1 })
    expect(blurReduce(hd, { amount: 100 })).toEqual({ x: 32, y: 32 })
    expect(blurReduce(hd, { amount: 40, direction: 'horizontal' })).toEqual({ x: 16, y: 1 })
    expect(blurReduce(hd, { amount: 40, direction: 'vertical' })).toEqual({ x: 1, y: 16 })
    const sizes = new Set(Array.from({ length: 1001 }, (_, i) => JSON.stringify(blurSize(hd, { amount: i / 10 }))))
    expect(sizes.size).toBeLessThanOrEqual(7)
  })

  it('Horizontal leaves the join between two bands sharp; Vertical blurs it', () => {
    const W = 64
    const H = 36
    const rgba = new Float32Array(W * H * 4)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rgba.set(y < H / 2 ? [0, 0, 0, 1] : [1, 1, 1, 1], (y * W + x) * 4)
    const image = { width: W, height: H, rgba }
    const across = blurReference(image, { amount: 60, direction: 'horizontal' })
    const down = blurReference(image, { amount: 60, direction: 'vertical' })
    expect([across(20, 17)[0], across(20, 18)[0]].map((v) => Math.round(v * 1e4) / 1e4)).toEqual([0, 1])
    // Just above the join, nearly half the light has come over.
    expect(toLinear([down(20, 17)[0]])[0]).toBeGreaterThan(0.35)
    expect(toLinear([down(20, 17)[0]])[0]).toBeLessThan(0.5)
  })
})
