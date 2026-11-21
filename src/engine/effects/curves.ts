/**
 * Curves (M10): a curve is a list of points (x, y, both 0–1, x increasing), stored as
 * text ("0,0 0.5,0.62 1,1") so it keyframes and saves like a choice: curves hold between
 * keyframes (decision in the plan: whole states, smooth morphing later). The shape between
 * points is a natural cubic spline, as Photoshop's Curves draws it, clipped to 0–1; outside
 * the first and last points it's flat.
 */

export type CurvePoint = [number, number]

export const IDENTITY_CURVE = '0,0 1,1'
/** Samples a curve is baked into for the GPU (linear in between). */
export const CURVE_SAMPLES = 256
export const MAX_CURVE_POINTS = 16

/** The points of a curve, or null if the text isn't one (two to 16 points, x strictly increasing, all within 0–1). */
export function parseCurve(text: string): CurvePoint[] | null {
  const parts = text.trim().split(/\s+/)
  if (parts.length < 2 || parts.length > MAX_CURVE_POINTS) return null
  const points: CurvePoint[] = []
  for (const part of parts) {
    const [x, y, ...rest] = part.split(',').map(Number)
    if (rest.length || x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null
    if (points.length && x <= points[points.length - 1]![0]) return null
    points.push([x, y])
  }
  return points
}

const round = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000

export function formatCurve(points: readonly CurvePoint[]): string {
  return points.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')
}

/** Second derivatives of the natural cubic spline through the points. */
function secondDerivatives(p: readonly CurvePoint[]): number[] {
  const n = p.length
  const m = new Array<number>(n).fill(0)
  if (n < 3) return m
  const u = new Array<number>(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    const sig = (p[i]![0] - p[i - 1]![0]) / (p[i + 1]![0] - p[i - 1]![0])
    const q = sig * m[i - 1]! + 2
    m[i] = (sig - 1) / q
    const d = (p[i + 1]![1] - p[i]![1]) / (p[i + 1]![0] - p[i]![0]) - (p[i]![1] - p[i - 1]![1]) / (p[i]![0] - p[i - 1]![0])
    u[i] = ((6 * d) / (p[i + 1]![0] - p[i - 1]![0]) - sig * u[i - 1]!) / q
  }
  for (let i = n - 2; i >= 0; i--) m[i] = m[i]! * m[i + 1]! + u[i]!
  return m
}

/** The curve's value at x (0–1). */
export function curveValue(points: readonly CurvePoint[], x: number, m = secondDerivatives(points)): number {
  const n = points.length
  if (x <= points[0]![0]) return points[0]![1]
  if (x >= points[n - 1]![0]) return points[n - 1]![1]
  let hi = 1
  while (points[hi]![0] < x) hi++
  const lo = hi - 1
  const h = points[hi]![0] - points[lo]![0]
  const a = (points[hi]![0] - x) / h
  const b = (x - points[lo]![0]) / h
  const y = a * points[lo]![1] + b * points[hi]![1] + (((a * a * a - a) * m[lo]! + (b * b * b - b) * m[hi]!) * h * h) / 6
  return Math.min(1, Math.max(0, y))
}

/** The curve sampled at CURVE_SAMPLES evenly spaced inputs, 0 to 1 (what the shader reads). */
export function curveTable(text: string): Float32Array {
  const points = parseCurve(text) ?? parseCurve(IDENTITY_CURVE)!
  const m = secondDerivatives(points)
  const out = new Float32Array(CURVE_SAMPLES)
  for (let i = 0; i < CURVE_SAMPLES; i++) out[i] = curveValue(points, i / (CURVE_SAMPLES - 1), m)
  return out
}

/** The table read the way the shader reads it (linear between samples), for CPU references. */
export function tableValue(table: Float32Array, x: number): number {
  const f = Math.min(1, Math.max(0, x)) * (table.length - 1)
  const i = Math.min(table.length - 2, Math.floor(f))
  const t = f - i
  return table[i]! + (table[i + 1]! - table[i]!) * t
}

/**
 * Curve shapes (M16). `tone`: the curves above, from (0,0) to (1,1). `flat` and `hue` (Hue
 * Curves, HSL-style): a level across the graph, 0.5 where nothing changes, and no points at all
 * when untouched (stored as ''); one point is a level through it. A `hue` curve wraps around
 * (x is a hue, 0 and 1 the same), so it runs on past either end into the other. Flat and hue
 * curves are monotone cubics: a point bends the curve only between its neighbours.
 */
export type CurveShape = 'tone' | 'flat' | 'hue'

/** An untouched flat or hue curve: no points, 0.5 everywhere. */
export const FLAT_CURVE = ''

export function parseShapedCurve(text: string, shape: CurveShape = 'tone'): CurvePoint[] | null {
  if (shape === 'tone') return parseCurve(text)
  const trimmed = text.trim()
  if (!trimmed) return []
  const parts = trimmed.split(/\s+/)
  if (parts.length > MAX_CURVE_POINTS) return null
  const points: CurvePoint[] = []
  for (const part of parts) {
    const [x, y, ...rest] = part.split(',').map(Number)
    if (rest.length || x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null
    if (shape === 'hue' && x >= 1) return null
    if (points.length && x <= points[points.length - 1]![0]) return null
    points.push([x, y])
  }
  return points
}

/**
 * Monotone cubic (Fritsch–Carlson) through the points: no overshoot, so a point moves the curve
 * only between its neighbours and a level stays level elsewhere (as Lumetri's hue curves behave).
 * Flat beyond the first and last points.
 */
function monotone(p: readonly CurvePoint[]): (x: number) => number {
  const n = p.length
  const secant = p.slice(0, -1).map((a, i) => (p[i + 1]![1] - a[1]) / (p[i + 1]![0] - a[0]))
  const slope = p.map((_, i) => {
    if (i === 0) return secant[0]!
    if (i === n - 1) return secant[n - 2]!
    const a = secant[i - 1]!
    const b = secant[i]!
    if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) return 0
    const h0 = p[i]![0] - p[i - 1]![0]
    const h1 = p[i + 1]![0] - p[i]![0]
    // Weighted harmonic mean (Fritsch–Butland), which keeps each piece monotone.
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b)
  })
  return (x) => {
    if (x <= p[0]![0]) return p[0]![1]
    if (x >= p[n - 1]![0]) return p[n - 1]![1]
    let hi = 1
    while (p[hi]![0] < x) hi++
    const lo = hi - 1
    const h = p[hi]![0] - p[lo]![0]
    const t = (x - p[lo]![0]) / h
    const t2 = t * t
    const t3 = t2 * t
    const y = (2 * t3 - 3 * t2 + 1) * p[lo]![1] + (t3 - 2 * t2 + t) * h * slope[lo]! + (-2 * t3 + 3 * t2) * p[hi]![1] + (t3 - t2) * h * slope[hi]!
    return Math.min(1, Math.max(0, y))
  }
}

/** A shaped curve as a function of x (0–1), for drawing and the tables. */
export function shapedCurve(points: readonly CurvePoint[], shape: CurveShape = 'tone'): (x: number) => number {
  if (shape === 'tone') {
    const m = secondDerivatives(points)
    return (x) => curveValue(points, x, m)
  }
  if (points.length === 0) return () => 0.5
  if (points.length === 1) return () => points[0]![1]
  if (shape === 'flat') return monotone(points)
  // Hue: the points repeated a turn either side, so the curve runs on across 0 and 1.
  const ring: CurvePoint[] = [...points.map(([x, y]): CurvePoint => [x - 1, y]), ...points, ...points.map(([x, y]): CurvePoint => [x + 1, y])]
  const f = monotone(ring)
  return (x) => f(x - Math.floor(x))
}

/** A shaped curve sampled at CURVE_SAMPLES evenly spaced inputs, 0 to 1 (what the shader reads). */
export function shapedCurveTable(text: string, shape: CurveShape = 'tone'): Float32Array {
  if (shape === 'tone') return curveTable(text)
  const f = shapedCurve(parseShapedCurve(text, shape) ?? [], shape)
  const out = new Float32Array(CURVE_SAMPLES)
  for (let i = 0; i < CURVE_SAMPLES; i++) out[i] = f(i / (CURVE_SAMPLES - 1))
  return out
}
