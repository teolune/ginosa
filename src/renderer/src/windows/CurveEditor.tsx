import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { IDENTITY_CURVE, MAX_CURVE_POINTS, formatCurve, parseShapedCurve, shapedCurve, type CurvePoint, type CurveShape } from '@engine/effects/curves'
import { fromOklab, toDisplay } from '@engine/effects/colour-spaces'

/**
 * A curve, edited as in Photoshop: click to add a point (up to 16), drag points to reshape,
 * drag one off the graph or double-click it to remove it, arrow keys to nudge the selected
 * point by one level (Shift: ten). The ends can move too. A drag is one undo step.
 * Flat and hue curves (M16, Hue Curves) start as a level line with no points, the middle
 * changing nothing; their x axis is drawn as a strip (hues, black to white, or grey to colour).
 */

const SIZE = 256
const PAD = 8
const VIEW = SIZE + 2 * PAD
/** Closest two points may be along x (in 0–1). */
const GAP = 1 / 255
/** How far off the graph (in 0–1) a dragged point is removed. */
const OFF = 0.12
/** Hit radius around a point, in graph pixels. */
const HIT = 9
/** How far either side of a level curve's first point its two level points go. */
const ANCHOR = 0.1

export const CHANNEL_COLOURS: Record<string, string> = { master: '#d9d9d9', red: '#ff6b6b', green: '#4fd47a', blue: '#6b9bff' }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const level = (v: number) => Math.round(v * 255)

type Axis = 'hue' | 'luma' | 'sat'
type Changes = 'saturation' | 'hue' | 'lightness'

/** The strip's colour at x for each kind of axis. */
function stripColour(axis: Axis, x: number): string {
  const rgb =
    axis === 'hue'
      ? toDisplay(fromOklab([0.72, 0.13 * Math.cos(x * Math.PI * 2), 0.13 * Math.sin(x * Math.PI * 2)]))
      : axis === 'luma'
        ? [x, x, x]
        : toDisplay(fromOklab([0.65, 0.2 * x, 0.08 * x]))
  return `rgb(${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(',')})`
}

function xText(axis: Axis | undefined, x: number): string {
  if (axis === 'hue') return `Hue ${Math.round(x * 360)}°`
  if (axis === 'luma') return `Luma ${Math.round(x * 100)}%`
  if (axis === 'sat') return `Saturation ${Math.round(x * 100)}%`
  return `Input ${level(x)}`
}

function yText(changes: Changes | undefined, y: number): string {
  if (changes === 'saturation') return `saturation ×${(2 * y).toFixed(2)}`
  if (changes === 'hue') return `${y >= 0.5 ? '+' : '−'}${Math.round(Math.abs(y - 0.5) * 360)}°`
  if (changes === 'lightness') return `lightness ×${(0.5 + y).toFixed(2)}`
  return `Output ${level(y)}`
}

export function CurveEditor({ value, onChange, colour, disabled, label, shape = 'tone', axis, changes }: { value: string; onChange(value: string): void; colour: string; disabled: boolean; label: string; shape?: CurveShape; axis?: Axis; changes?: Changes }) {
  const level0 = shape !== 'tone'
  const stored = useMemo(() => parseShapedCurve(value, shape) ?? (level0 ? [] : parseShapedCurve(IDENTITY_CURVE)!), [value, shape, level0])
  // Fewest points: a tone curve keeps its two ends; a level can lose them all.
  const fewest = level0 ? 0 : 2
  const maxX = shape === 'hue' ? 1 - GAP : 1
  const [selected, setSelected] = useState<number | null>(null)
  // While a point is dragged off the graph it's shown removed, and removed on release.
  const [drag, setDrag] = useState<{ index: number; off: boolean } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const points = drag?.off ? stored.filter((_, i) => i !== drag.index) : stored

  const toCurve = (event: { clientX: number; clientY: number }): CurvePoint => {
    const r = svg.current!.getBoundingClientRect()
    const x = (((event.clientX - r.left) / r.width) * VIEW - PAD) / SIZE
    const y = 1 - (((event.clientY - r.top) / r.height) * VIEW - PAD) / SIZE
    return [x, y]
  }
  const commit = (next: CurvePoint[]) => {
    const text = formatCurve(next)
    if (text !== formatCurve(stored)) onChange(text)
  }
  /** Moves point `index` towards (x, y), kept between its neighbours. */
  const moved = (index: number, [x, y]: CurvePoint): CurvePoint[] => {
    const lo = index > 0 ? stored[index - 1]![0] + GAP : 0
    const hi = index < stored.length - 1 ? stored[index + 1]![0] - GAP : maxX
    return stored.map((p, i) => (i === index ? [Math.min(hi, Math.max(lo, x)), clamp01(y)] : p))
  }
  const hitTest = (event: { clientX: number; clientY: number }): number | null => {
    const r = svg.current!.getBoundingClientRect()
    const scale = r.width / VIEW
    let best: number | null = null
    let distance = HIT * scale
    stored.forEach(([px, py], i) => {
      const sx = r.left + (PAD + px * SIZE) * scale
      const sy = r.top + (PAD + (1 - py) * SIZE) * scale
      const d = Math.hypot(event.clientX - sx, event.clientY - sy)
      if (d <= distance) (distance = d), (best = i)
    })
    return best
  }

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled || event.button !== 0) return
    svg.current!.focus({ preventScroll: true })
    let index = hitTest(event)
    if (index === null) {
      const [x, y] = toCurve(event)
      if (x < 0 || x > maxX || stored.length >= MAX_CURVE_POINTS) return
      if (stored.some(([px]) => Math.abs(px - x) < GAP)) return
      let next: CurvePoint[] = [...stored, [x, clamp01(y)]]
      // The first point on a level curve comes with a level point either side (as Lumetri's
      // eyedropper), so dragging it bends the curve there and nowhere else.
      if (level0 && stored.length === 0) {
        const wrap = (v: number) => (shape === 'hue' ? v - Math.floor(v) : v)
        const sides = [x - ANCHOR, x + ANCHOR].map(wrap).filter((v) => v >= 0 && v <= maxX)
        next = [...next, ...sides.map((v): CurvePoint => [v, 0.5])]
      }
      next.sort((a, b) => a[0] - b[0])
      index = next.findIndex(([px]) => px === x)
      commit(next)
    }
    setSelected(index)
    setDrag({ index, off: false })
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A pointer the browser doesn't know (a test's): nothing to capture.
    }
  }
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag) return
    const [x, y] = toCurve(event)
    const off = stored.length > fewest && (x < -OFF || x > 1 + OFF || y < -OFF || y > 1 + OFF)
    if (off !== drag.off) setDrag({ ...drag, off })
    if (!off) commit(moved(drag.index, [x, y]))
  }
  const onPointerUp = () => {
    if (drag?.off) {
      commit(stored.filter((_, i) => i !== drag.index))
      setSelected(null)
    }
    setDrag(null)
  }
  const remove = (index: number) => {
    if (stored.length <= fewest) return
    commit(stored.filter((_, i) => i !== index))
    setSelected(null)
  }
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (disabled || selected === null || selected >= stored.length) return
    const step = (event.shiftKey ? 10 : 1) / 255
    const [x, y] = stored[selected]!
    const nudge: Record<string, CurvePoint> = { ArrowLeft: [x - step, y], ArrowRight: [x + step, y], ArrowUp: [x, y + step], ArrowDown: [x, y - step] }
    if (nudge[event.key]) {
      event.preventDefault()
      event.stopPropagation()
      commit(moved(selected, nudge[event.key]!))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      remove(selected)
    }
  }

  const path = useMemo(() => {
    const steps = 128
    const f = shapedCurve(points, shape)
    return Array.from({ length: steps + 1 }, (_, i) => {
      const x = i / steps
      return `${i ? 'L' : 'M'}${(PAD + x * SIZE).toFixed(1)},${(PAD + (1 - f(x)) * SIZE).toFixed(1)}`
    }).join(' ')
  }, [points, shape])
  const strip = useMemo(() => (axis ? Array.from({ length: 13 }, (_, i) => ({ offset: i / 12, colour: stripColour(axis, i / 12) })) : null), [axis])
  const stripId = `strip-${label.replace(/\W+/g, '')}`
  const shown = selected !== null && !drag?.off ? stored[selected] : null
  return (
    <div className="curve-editor">
      <svg
        ref={svg}
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        className={`curve-graph ${disabled ? 'disabled' : ''}`}
        role="application"
        aria-label={`${label} curve`}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {strip && (
          <defs>
            <linearGradient id={stripId} x1="0" x2="1" y1="0" y2="0">
              {strip.map((s) => (
                <stop key={s.offset} offset={s.offset} stopColor={s.colour} />
              ))}
            </linearGradient>
          </defs>
        )}
        <rect x={PAD} y={PAD} width={SIZE} height={SIZE} className="curve-bg" />
        {strip && <rect x={PAD} y={PAD} width={SIZE} height={SIZE} fill={`url(#${stripId})`} opacity={0.16} pointerEvents="none" />}
        {strip && <rect x={PAD} y={PAD + SIZE - 10} width={SIZE} height={10} fill={`url(#${stripId})`} pointerEvents="none" />}
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f} className="curve-grid">
            <line x1={PAD + f * SIZE} y1={PAD} x2={PAD + f * SIZE} y2={PAD + SIZE} />
            <line x1={PAD} y1={PAD + f * SIZE} x2={PAD + SIZE} y2={PAD + f * SIZE} />
          </g>
        ))}
        {level0 ? <line className="curve-diagonal" x1={PAD} y1={PAD + SIZE / 2} x2={PAD + SIZE} y2={PAD + SIZE / 2} /> : <line className="curve-diagonal" x1={PAD} y1={PAD + SIZE} x2={PAD + SIZE} y2={PAD} />}
        <path d={path} className="curve-line" style={{ stroke: colour }} />
        {stored.map(([x, y], i) => (
          <rect
            key={i}
            className={`curve-point ${i === selected ? 'selected' : ''} ${drag?.off && drag.index === i ? 'removing' : ''}`}
            x={PAD + x * SIZE - 4}
            y={PAD + (1 - y) * SIZE - 4}
            width={8}
            height={8}
            onDoubleClick={(event) => (event.stopPropagation(), remove(i))}
          />
        ))}
      </svg>
      <div className="curve-readout muted small">
        {drag?.off ? 'Release to remove this point' : shown ? `${xText(axis, shown[0])} → ${yText(changes, shown[1])}` : stored.length >= MAX_CURVE_POINTS ? `${MAX_CURVE_POINTS} points (the most)` : level0 ? 'Click to add a point (the middle changes nothing) · drag one off or double-click to remove' : 'Click to add a point · drag one off or double-click to remove'}
      </div>
    </div>
  )
}
