import { SKIN_ANGLE, TARGETS, vectorPlace, waveLevel, type Histogram, type Trace, type Vectors } from '@engine/scopes/scopes'

/**
 * Drawing the scopes (M16) on 2D canvases: traces as light (brighter where more pixels fall,
 * on a log scale, times the window's brightness), with the graticules on top.
 */

const GRID = 'rgba(255, 255, 255, 0.16)'
const LABEL = 'rgba(255, 255, 255, 0.5)'

function fit(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } {
  const ratio = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(canvas.clientWidth * ratio))
  const h = Math.max(1, Math.round(canvas.clientHeight * ratio))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#060508'
  ctx.fillRect(0, 0, w, h)
  return { ctx, w, h }
}

/** A trace's light: log of the count against a reference count, times the gain. */
const light = (count: number, reference: number, gain: number) => (count === 0 ? 0 : Math.min(1, (gain * Math.log1p(count)) / Math.log1p(reference)))

/** Traces into an image `columns × levels` (bottom level at the bottom), each in its colour, added. */
function traceImage(traces: Trace[], colours: Array<[number, number, number]>, reference: number, gain: number): ImageData {
  const { columns, levels } = traces[0]!
  const image = new ImageData(columns, levels)
  for (let c = 0; c < columns; c++)
    for (let l = 0; l < levels; l++) {
      let r = 0
      let g = 0
      let b = 0
      traces.forEach((t, i) => {
        const v = light(t.counts[c * levels + l]!, reference, gain)
        r += v * colours[i]![0]
        g += v * colours[i]![1]
        b += v * colours[i]![2]
      })
      const p = ((levels - 1 - l) * columns + c) * 4
      image.data[p] = Math.min(255, r)
      image.data[p + 1] = Math.min(255, g)
      image.data[p + 2] = Math.min(255, b)
      image.data[p + 3] = 255
    }
  return image
}

function blit(ctx: CanvasRenderingContext2D, image: ImageData, x: number, y: number, w: number, h: number): void {
  const off = new OffscreenCanvas(image.width, image.height)
  off.getContext('2d')!.putImageData(image, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(off, x, y, w, h)
}

/** IRE lines: 0, 25, 50, 75, 100 (and the 109 over). */
function waveGrid(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ratio: number): void {
  ctx.font = `${10 * ratio}px -apple-system, sans-serif`
  ctx.textBaseline = 'middle'
  for (const ire of [0, 25, 50, 75, 100]) {
    const py = y + h * (1 - waveLevel(ire / 100))
    ctx.strokeStyle = GRID
    ctx.lineWidth = ratio
    ctx.beginPath()
    ctx.moveTo(x, Math.round(py) + 0.5)
    ctx.lineTo(x + w, Math.round(py) + 0.5)
    ctx.stroke()
    ctx.fillStyle = LABEL
    ctx.fillText(String(ire), x + 3 * ratio, py - 6 * ratio)
  }
}

export function drawWaveform(canvas: HTMLCanvasElement, traces: Trace[], rows: number, gain: number): void {
  const { ctx, w, h } = fit(canvas)
  if (!traces.length) return
  const ratio = window.devicePixelRatio || 1
  const colours: Array<[number, number, number]> = traces.length === 1 ? [[170, 255, 190]] : [[255, 60, 60], [60, 255, 80], [80, 120, 255]]
  blit(ctx, traceImage(traces, colours, rows * 0.25, gain), 0, 0, w, h)
  waveGrid(ctx, 0, 0, w, h, ratio)
}

export function drawParade(canvas: HTMLCanvasElement, traces: Trace[], rows: number, gain: number): void {
  const { ctx, w, h } = fit(canvas)
  if (traces.length !== 3) return
  const ratio = window.devicePixelRatio || 1
  const colours: Array<[number, number, number]> = [[255, 70, 70], [70, 255, 90], [90, 130, 255]]
  const third = w / 3
  traces.forEach((t, i) => blit(ctx, traceImage([t], [colours[i]!], rows * 0.25, gain), i * third + ratio, 0, third - 2 * ratio, h))
  waveGrid(ctx, 0, 0, w, h, ratio)
  ctx.strokeStyle = GRID
  for (const x of [third, 2 * third]) {
    ctx.beginPath()
    ctx.moveTo(Math.round(x) + 0.5, 0)
    ctx.lineTo(Math.round(x) + 0.5, h)
    ctx.stroke()
  }
}

export function drawVectorscope(canvas: HTMLCanvasElement, vectors: Vectors, pixels: number, gain: number): void {
  const { ctx, w, h } = fit(canvas)
  const ratio = window.devicePixelRatio || 1
  const side = Math.min(w, h)
  const x0 = (w - side) / 2
  const y0 = (h - side) / 2
  const { size, counts } = vectors
  const image = new ImageData(size, size)
  const reference = Math.max(4, pixels / 400)
  for (let i = 0; i < counts.length; i++) {
    const v = light(counts[i]!, reference, gain) * 255
    image.data[i * 4] = v * 0.8
    image.data[i * 4 + 1] = v
    image.data[i * 4 + 2] = v * 0.85
    image.data[i * 4 + 3] = 255
  }
  blit(ctx, image, x0, y0, side, side)
  const toCanvas = (cb: number, cr: number): [number, number] => {
    const [x, y] = vectorPlace(cb, cr, size)
    return [x0 + (x / size) * side, y0 + (y / size) * side]
  }
  ctx.strokeStyle = GRID
  ctx.lineWidth = ratio
  // The 100% circle and the centre cross.
  const [cx, cy] = toCanvas(0, 0)
  const radius = (side / 2) * vectors.reach
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - 6 * ratio, cy)
  ctx.lineTo(cx + 6 * ratio, cy)
  ctx.moveTo(cx, cy - 6 * ratio)
  ctx.lineTo(cx, cy + 6 * ratio)
  ctx.stroke()
  // The skin-tone line.
  const a = (SKIN_ANGLE * Math.PI) / 180
  ctx.strokeStyle = 'rgba(255, 196, 140, 0.35)'
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx + Math.cos(a) * radius, cy - Math.sin(a) * radius)
  ctx.stroke()
  // The 75% targets.
  ctx.font = `${10 * ratio}px -apple-system, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  for (const t of TARGETS) {
    const [tx, ty] = toCanvas(t.chroma[0], t.chroma[1])
    const b = 5 * ratio
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
    ctx.strokeRect(tx - b, ty - b, 2 * b, 2 * b)
    ctx.fillStyle = LABEL
    const away = 16 * ratio
    const d = Math.hypot(tx - cx, ty - cy) || 1
    ctx.fillText(t.label, tx + ((tx - cx) / d) * away, ty + ((ty - cy) / d) * away)
  }
  ctx.textAlign = 'left'
}

export function drawHistogram(canvas: HTMLCanvasElement, hist: Histogram, gain: number): void {
  const { ctx, w, h } = fit(canvas)
  const { bins } = hist
  // Square-root scale, the tallest inner bin to the top (black and white often spike).
  let top = 1
  for (const channel of [hist.r, hist.g, hist.b, hist.luma]) for (let i = 1; i < bins - 1; i++) top = Math.max(top, channel[i]!)
  const height = (count: number) => Math.min(h, Math.sqrt(count / top) * h * Math.min(1, 0.6 + 0.4 * gain))
  ctx.globalCompositeOperation = 'lighter'
  const draw = (channel: Uint32Array, colour: string) => {
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let i = 0; i < bins; i++) ctx.lineTo((i / (bins - 1)) * w, h - height(channel[i]!))
    ctx.lineTo(w, h)
    ctx.closePath()
    ctx.fill()
  }
  draw(hist.r, 'rgba(255, 60, 60, 0.55)')
  draw(hist.g, 'rgba(60, 255, 80, 0.55)')
  draw(hist.b, 'rgba(80, 120, 255, 0.6)')
  ctx.globalCompositeOperation = 'source-over'
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
  ctx.lineWidth = window.devicePixelRatio || 1
  ctx.beginPath()
  for (let i = 0; i < bins; i++) {
    const x = (i / (bins - 1)) * w
    const y = h - height(hist.luma[i]!)
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  }
  ctx.stroke()
  ctx.strokeStyle = GRID
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath()
    ctx.moveTo(Math.round(f * w) + 0.5, 0)
    ctx.lineTo(Math.round(f * w) + 0.5, h)
    ctx.stroke()
  }
}
