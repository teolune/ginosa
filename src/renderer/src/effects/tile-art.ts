import type { LibraryCategory } from '@engine/effects/library'

/**
 * The effects menu's tile pictures (M19), drawn here in ginosa's colours: each shows what's in its
 * category (rack cubes, blocks torn sideways, grain breaking into cells…). Drawn once, on demand.
 */
const W = 440
const H = 200

/** The same "random" numbers every time, so a tile never changes between launches. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Draw = (c: CanvasRenderingContext2D, r: () => number) => void

function wash(c: CanvasRenderingContext2D, from: string, to: string, angle = 0.5): void {
  const g = c.createLinearGradient(0, 0, W, H * 2 * angle)
  g.addColorStop(0, from)
  g.addColorStop(1, to)
  c.fillStyle = g
  c.fillRect(0, 0, W, H)
}

function glow(c: CanvasRenderingContext2D, x: number, y: number, radius: number, colour: string): void {
  const g = c.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, colour)
  g.addColorStop(1, 'transparent')
  c.fillStyle = g
  c.fillRect(0, 0, W, H)
}

/** Fine noise over the whole tile, so the flat areas have some tooth. */
function tooth(c: CanvasRenderingContext2D, r: () => number, strength: number): void {
  const image = c.getImageData(0, 0, W, H)
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (r() - 0.5) * strength
    for (let k = 0; k < 3; k++) image.data[i + k] = image.data[i + k]! + n
  }
  c.putImageData(image, 0, 0)
}

const DRAW: Record<LibraryCategory, Draw> = {
  // Channel Rack cubes, the hits lit.
  beat(c, r) {
    wash(c, '#1b1430', '#0f0b18')
    const cell = 27
    for (let row = 0; row < 8; row++)
      for (let i = 0; i < 17; i++) {
        const hit = row % 2 === 0 ? i % 4 === (row / 2) % 4 : r() > 0.86
        const x = i * cell + 3
        const y = row * cell - 6
        c.fillStyle = hit ? `rgba(${170 + r() * 40}, ${125 + r() * 30}, 255, ${0.55 + r() * 0.4})` : `rgba(130, 110, 180, ${0.07 + r() * 0.06})`
        c.beginPath()
        c.roundRect(x, y, cell - 7, cell - 7, 5)
        c.fill()
        if (hit) glow(c, x + 10, y + 10, 34, 'rgba(160, 115, 255, 0.16)')
      }
  },
  // Points of light joined up.
  favourites(c, r) {
    wash(c, '#241a2c', '#100c16')
    const points = Array.from({ length: 26 }, () => ({ x: r() * W, y: r() * H, s: 0.8 + r() ** 3 * 3.4 }))
    c.strokeStyle = 'rgba(240, 215, 170, 0.13)'
    c.lineWidth = 1
    points.forEach((p, i) =>
      points.slice(i + 1).forEach((q) => {
        if (Math.hypot(p.x - q.x, p.y - q.y) > 78) return
        c.beginPath()
        c.moveTo(p.x, p.y)
        c.lineTo(q.x, q.y)
        c.stroke()
      })
    )
    for (const p of points) {
      glow(c, p.x, p.y, p.s * 9, 'rgba(255, 214, 150, 0.22)')
      c.fillStyle = 'rgba(255, 236, 205, 0.85)'
      c.beginPath()
      c.arc(p.x, p.y, p.s, 0, Math.PI * 2)
      c.fill()
    }
  },
  // Three lights overlapping.
  colour(c) {
    c.fillStyle = '#100c17'
    c.fillRect(0, 0, W, H)
    c.globalCompositeOperation = 'lighter'
    glow(c, W * 0.3, H * 0.25, 170, 'rgba(230, 80, 135, 0.95)')
    glow(c, W * 0.5, H * 0.95, 185, 'rgba(105, 75, 245, 1)')
    glow(c, W * 0.72, H * 0.3, 165, 'rgba(45, 160, 190, 0.9)')
    glow(c, W * 0.52, H * 0.1, 110, 'rgba(240, 165, 80, 0.6)')
    c.globalCompositeOperation = 'source-over'
  },
  // A picture whose blocks have been dragged sideways.
  time(c, r) {
    wash(c, '#2a1650', '#120c1e', 0.8)
    glow(c, W * 0.38, H * 0.45, 130, 'rgba(240, 95, 180, 0.95)')
    glow(c, W * 0.62, H * 0.55, 120, 'rgba(100, 130, 255, 0.9)')
    glow(c, W * 0.5, H * 0.2, 70, 'rgba(255, 215, 235, 0.7)')
    const block = 20
    for (let pass = 0; pass < 3; pass++)
      for (let y = 0; y < H; y += block) {
        const length = Math.floor(2 + r() * 9)
        const from = Math.floor(r() * (W / block - length)) * block
        const push = Math.round((r() - 0.35) * 110)
        c.drawImage(c.canvas, from, y, block, block, from, y, block * length, block)
        c.drawImage(c.canvas, from, y, block * length, block, from + push, y, block * length, block)
      }
  },
  // Grain at the left turning into bigger and bigger cells.
  texture(c, r) {
    for (let x = 0; x < W; ) {
      const size = Math.round(2 + (x / W) ** 2 * 46)
      for (let y = 0; y < H; y += size) {
        const v = 24 + r() * 62 + 26 * Math.sin((x + y) / 70)
        c.fillStyle = `rgb(${v * 1.02}, ${v * 0.88}, ${v * 1.38})`
        c.fillRect(x, y, size, size)
      }
      x += size
    }
  },
  // A round light, its colours pulled apart, with strips of it slipping sideways.
  glitch(c, r) {
    c.fillStyle = '#0c0a12'
    c.fillRect(0, 0, W, H)
    c.globalCompositeOperation = 'lighter'
    for (const [dx, colour] of [[-15, 'rgb(225, 45, 95)'], [0, 'rgb(70, 60, 210)'], [15, 'rgb(35, 170, 190)']] as const) {
      c.strokeStyle = colour
      c.lineWidth = 17
      for (const radius of [38, 78]) {
        c.beginPath()
        c.arc(W * 0.62 + dx, H * 0.5, radius, 0, Math.PI * 2)
        c.stroke()
      }
    }
    c.globalCompositeOperation = 'source-over'
    for (let i = 0; i < 11; i++) {
      const y = Math.floor(r() * H)
      const h = Math.floor(3 + r() * 17)
      c.drawImage(c.canvas, 0, y, W, h, Math.round((r() - 0.5) * 130), y, W, h)
    }
  },
  // A tube screen: lines, a rolling tear and a soft glow in the middle.
  lofi(c, r) {
    c.fillStyle = '#0a0a10'
    c.fillRect(0, 0, W, H)
    glow(c, W * 0.55, H * 0.45, 230, 'rgba(120, 105, 200, 0.75)')
    glow(c, W * 0.7, H * 0.7, 130, 'rgba(70, 160, 170, 0.4)')
    for (let y = 120; y < 152; y += 2) {
      c.fillStyle = `rgba(225, 215, 255, ${0.12 + r() * 0.5})`
      c.fillRect(r() * W * 0.7, y, 30 + r() * 190, 1.5)
    }
    c.fillStyle = 'rgba(5, 4, 10, 0.6)'
    for (let y = 0; y < H; y += 5) c.fillRect(0, y, W, 2.4)
  },
  // One frame, turned and pulled closer again and again.
  impact(c) {
    wash(c, '#191430', '#0d0a14')
    c.translate(W * 0.6, H * 0.52)
    for (let i = 0; i < 22; i++) {
      const s = 9 * 1.17 ** i
      c.save()
      c.rotate(i * 0.075)
      c.strokeStyle = `rgba(${150 + i * 4}, ${120 + i * 2}, 250, ${0.9 - i * 0.035})`
      c.lineWidth = 1 + i * 0.09
      c.strokeRect((-s * 16) / 18, -s / 2, (s * 16) / 9, s)
      c.restore()
    }
    c.setTransform(1, 0, 0, 1, 0, 0)
  },
  // A stack of layers.
  presets(c) {
    wash(c, '#1c1826', '#0f0c15')
    for (let i = 0; i < 9; i++) {
      const y = 170 - i * 21
      c.beginPath()
      c.moveTo(W * 0.5, y - 46)
      c.lineTo(W * 0.5 + 175, y)
      c.lineTo(W * 0.5, y + 46)
      c.lineTo(W * 0.5 - 175, y)
      c.closePath()
      c.fillStyle = `rgba(${90 + i * 11}, ${70 + i * 8}, ${165 + i * 9}, 0.2)`
      c.fill()
      c.strokeStyle = `rgba(200, 175, 255, ${0.1 + i * 0.045})`
      c.stroke()
    }
  }
}

const made = new Map<LibraryCategory, string>()

/** A tile's picture as a CSS image. */
export function tileArt(category: LibraryCategory): string {
  const known = made.get(category)
  if (known) return known
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) return 'none'
  const r = seeded(category.length * 7919 + category.charCodeAt(0))
  DRAW[category](c, r)
  tooth(c, r, 16)
  const url = `url(${canvas.toDataURL('image/webp', 0.9)})`
  made.set(category, url)
  return url
}
