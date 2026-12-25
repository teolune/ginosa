import { describe, expect, it } from 'vitest'
import { blobDraw, blobTrack, type BlobSlot, type BlobState } from '../../effects/blob-tracking/reference'
import { dotOn } from '../../effects/blob-tracking/font'
import { blobGrid, blobTiles, SLOTS } from '../../effects/blob-tracking/size'
import { effectById } from '../../effects/registry'
import type { RefImage } from '../../effects/shared/reference'
import { defaultParams } from './params'
import type { ParamValue } from './types'

/** Blob Tracking (M19 part 2): that boxes find things, hold on to them with the same number, and let go (vfxgpu checks the GPU). */
const [W, H] = [192, 108]
type Thing = { x: number; y: number; r?: number; c?: number[] }
const scene = (things: Thing[], w = W, h = H): RefImage => {
  const rgba = new Float32Array(w * h * 4)
  const k = h / H
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const hit = things.find((t) => Math.hypot(x + 0.5 - t.x * k, y + 0.5 - t.y * k) < (t.r ?? 5) * k)
      rgba.set([...(hit ? (hit.c ?? [0.95, 0.95, 0.95]) : [0.2, 0.2, 0.2]), 1], (y * w + x) * 4)
    }
  return { width: w, height: h, rgba }
}
const params = (changes: Record<string, ParamValue> = {}) => ({ ...defaultParams(effectById('blob-tracking')!, { width: W, height: H }), ...changes })
const live = (s: BlobState | null) => (s?.slots ?? []).filter((b) => b.strength > 0)
/** A box's centre in pixels of the 192 × 108 picture. */
const place = (b: BlobSlot) => ({ x: (b.x / 96) * W, y: (b.y / 54) * H })
const run = (frames: number, at: (n: number) => RefImage, p: (n: number) => Record<string, ParamValue>, each?: (s: BlobState, n: number) => void) => {
  let state: BlobState | null = null
  for (let n = 0; n < frames; n++) {
    state = blobTrack(at(n), state, p(n))
    each?.(state, n)
  }
  return state!
}

describe('Blob Tracking', () => {
  it('follows each thing with the same box and the same number, even as they pass one another', () => {
    const things = (n: number): Thing[] => [{ x: 20 + n * 3, y: 30 }, { x: 170 - n * 3, y: 78 }, { x: 96, y: 54 + Math.sin(n / 6) * 12 }]
    const p = params({ count: 3 })
    const first = new Map<number, number>()
    run(45, (n) => scene(things(n)), () => p, (s, n) => {
      const boxes = live(s)
      expect(boxes, `frame ${n}`).toHaveLength(3)
      things(n).forEach((t, i) => {
        const near = boxes.reduce((a, b) => (Math.hypot(place(b).x - t.x, place(b).y - t.y) < Math.hypot(place(a).x - t.x, place(a).y - t.y) ? b : a))
        // Its middle is inside its box.
        expect(Math.abs(place(near).x - t.x), `thing ${i}, frame ${n}, across`).toBeLessThan((near.hx / 54) * H)
        expect(Math.abs(place(near).y - t.y), `thing ${i}, frame ${n}, down`).toBeLessThan((near.hy / 54) * H)
        if (n === 0) first.set(i, near.id)
        expect(near.id, `thing ${i}, frame ${n}`).toBe(first.get(i))
      })
    })
    expect(new Set(first.values()).size).toBe(3)
  })

  it('Movement ignores what’s still, and lets go once things stop', () => {
    const p = params({ follow: 'movement', count: 8 })
    const at = (n: number) => scene([{ x: 40, y: 30 }, { x: 60 + Math.min(n, 15) * 4, y: 80 }])
    run(60, at, () => p, (s, n) => {
      if (n === 0) expect(live(s)).toHaveLength(0)
      if (n > 3 && n < 15) {
        expect(live(s).length).toBeGreaterThan(0)
        for (const b of live(s)) expect(place(b).y).toBeGreaterThan(55)
      }
      if (n > 40) expect(live(s)).toHaveLength(0)
    })
  })

  it('A colour, Bright and Dark each find their own', () => {
    const things = [{ x: 40, y: 54, c: [0.9, 0.12, 0.1] }, { x: 96, y: 54, c: [0.98, 0.98, 0.98] }, { x: 150, y: 54, c: [0, 0, 0] }]
    const found = (changes: Record<string, ParamValue>) => live(run(3, () => scene(things), () => params(changes))).map((b) => Math.round(place(b).x))
    for (const [changes, x] of [[{ follow: 'colour', hue: 30 }, 40], [{ follow: 'bright' }, 96]] as const) {
      const boxes = found(changes)
      expect(boxes).toHaveLength(1)
      expect(Math.abs(boxes[0]! - x)).toBeLessThan(4)
    }
    // The ground is dark too, but the black dot is darkest: it's the first one found.
    expect(found({ follow: 'dark', count: 1, sensitivity: 20 }).every((x) => Math.abs(x - 150) < 4)).toBe(true)
  })

  it('New Targets makes every box let go once as it rises, and Let Go After does it on its own', () => {
    const crowd = Array.from({ length: 24 }, (_, i) => ({ x: 16 + (i % 6) * 32, y: 14 + Math.floor(i / 6) * 27 }))
    const ids = (s: BlobState) => live(s).map((b) => b.id).sort((a, b) => a - b)
    let before: number[] = []
    run(30, () => scene(crowd), (n) => params({ count: 6, size: 10, retarget: n >= 10 && n < 20 ? 100 : 0 }), (s, n) => {
      expect(live(s), `frame ${n}`).toHaveLength(6)
      // Frame 10 is the rise: all new. Staying up, and falling, change nothing.
      if (n === 10) expect(ids(s).some((id) => before.includes(id))).toBe(false)
      else if (n > 0) expect(ids(s), `frame ${n}`).toEqual(before)
      before = ids(s)
    })
    const seen = new Set<number>()
    run(60, () => scene(crowd), () => params({ count: 6, size: 10, life: 10 }), (s) => live(s).forEach((b) => seen.add(b.id)))
    expect(seen.size).toBeGreaterThan(20)
  })

  it('never has two boxes on one thing for long, nor more than asked for', () => {
    const crowd = (n: number) => Array.from({ length: 12 }, (_, i) => ({ x: 96 + Math.cos(i * 2.4 + n / 20) * (20 + i * 6), y: 54 + Math.sin(i * 2.4 + n / 20) * (8 + i * 3.4) }))
    for (const count of [0, 5, 32]) {
      let doubled = 0
      let used = 0
      run(50, (n) => scene(crowd(n)), () => params({ count, size: 10 }), (s) => {
        const boxes = live(s)
        expect(boxes.length).toBeLessThanOrEqual(count)
        const r = (10 / 200) * 54
        if (boxes.some((a, i) => boxes.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < 0.8 * r))) doubled++
        used = s.next
      })
      expect(doubled).toBeLessThan(10)
      // Twelve things in 50 frames: spare boxes don't keep trying the same ones.
      expect(used).toBeLessThan(40)
    }
  })

  it('finds the same things at half the size, as the preview does, and in any shape of frame', () => {
    const things = [{ x: 40, y: 30 }, { x: 150, y: 70 }, { x: 96, y: 90 }]
    const [full, half] = [scene(things, 384, 216), scene(things, 192, 108)].map((image) => live(run(8, () => image, () => params())))
    expect(half!.map((b) => b.id)).toEqual(full!.map((b) => b.id))
    half!.forEach((b, i) => expect(Math.hypot(b.x - full![i]!.x, b.y - full![i]!.y)).toBeLessThan(0.3))
    for (const [width, height] of [[1920, 1080], [3840, 2160], [1080, 1920], [1080, 1350], [4096, 1716], [500, 4000]] as const) {
      const g = blobGrid({ width, height })
      expect(g.width * g.height).toBeLessThan(5600)
      expect(blobTiles(g).width * blobTiles(g).height).toBeLessThanOrEqual(220)
    }
    expect(blobGrid({ width: 1920, height: 1080 })).toEqual({ width: 96, height: 54 })
  })

  it('draws nothing at 0%, black outside the boxes when asked, and the real place in its label', () => {
    const image = scene([{ x: 96, y: 54, r: 7 }])
    const state = run(12, () => image, () => params({ count: 1 }))
    const plain = blobDraw(image, state, params({ amount: 0 }))
    expect(plain(96, 54)).toEqual([image.rgba[(54 * W + 96) * 4], image.rgba[(54 * W + 96) * 4 + 1], image.rgba[(54 * W + 96) * 4 + 2], 1])
    const only = blobDraw(image, state, params({ outside: 'black', shape: 'none', labels: 'none', lines: 'none' }))
    expect(only(5, 5).slice(0, 3)).toEqual([0, 0, 0])
    expect(only(96, 54)[0]).toBeCloseTo(0.95, 2)
    const clear = blobDraw(image, state, params({ outside: 'clear', labels: 'none', lines: 'none' }))
    expect([clear(5, 5)[3], clear(96, 54)[3]]).toEqual([0, 1])
    // Read the x label back off the picture, a dot at a time ("x0096" at 1 pixel a dot).
    const b = live(state)[0]!
    const at = blobDraw(image, state, params({ shape: 'none', labels: 'position', text: 1 }))
    const [left, top] = [Math.floor(place(b).x - (b.hx / 54) * H), Math.floor(place(b).y + (b.hy / 54) * H + 3)]
    const read = [1, 2, 3, 4].map((n) => Array.from({ length: 10 }, (_, d) => d).find((d) => Array.from({ length: 35 }, (_, i) => i).every((i) => at(left + n * 6 + (i % 5), top + Math.floor(i / 5))[0] > 0.96 === dotOn(d, i % 5, Math.floor(i / 5)))))
    expect(Number(read.join(''))).toBe(Math.floor(place(b).x))
    expect(SLOTS).toBe(32)
  })
})
