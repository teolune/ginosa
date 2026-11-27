import { useEffect, useRef, useState } from 'react'
import { player, PERFORMANCE_STEPS, type PerformanceLevel } from '../playback/player'
import { useObservable } from '../state/observable'

/**
 * The performance slider (M18, your design): the button under the preview opens a small
 * slider above it (no window; clicking away or Esc folds it back), six steps from System Default
 * (purple, at the bottom) to Performance Mode (the brightest pink, at the top). Each step only
 * changes the preview; export always runs everything in full.
 */
export function PerformanceSlider() {
  useObservable(player)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        const next = Math.min(6, Math.max(1, player.level + (event.key === 'ArrowUp' ? 1 : -1))) as PerformanceLevel
        player.setLevel(next)
      }
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  const step = player.step
  // A point on the track → its step (bottom = 1, top = 6).
  const pick = (clientY: number) => {
    const rect = track.current?.getBoundingClientRect()
    if (!rect) return
    const t = 1 - (clientY - rect.top) / Math.max(1, rect.height)
    player.setLevel(Math.min(6, Math.max(1, Math.round(t * 5) + 1)) as PerformanceLevel)
  }
  const at = (level: number) => `${100 - ((level - 1) / 5) * 100}%`
  return (
    <span className="perf-slider" ref={box}>
      <button
        className={`perf-button ${open ? 'active' : ''}`}
        title={`Performance: ${step.label}. ${step.detail}. Export always runs everything in full.`}
        aria-label="Performance"
        aria-expanded={open}
        style={{ ['--step' as string]: step.colour }}
        onClick={() => setOpen(!open)}
      >
        <span className="perf-dot" />
        {step.level === 1 ? 'Full' : step.level === 6 ? 'Perf' : step.label}
      </button>
      {open && (
        <div className="perf-pop" role="dialog" aria-label="Performance slider">
          <div
            className="perf-track"
            ref={track}
            role="slider"
            aria-valuemin={1}
            aria-valuemax={6}
            aria-valuenow={step.level}
            aria-valuetext={step.label}
            onPointerDown={(event) => {
              dragging.current = true
              event.currentTarget.setPointerCapture(event.pointerId)
              pick(event.clientY)
            }}
            onPointerMove={(event) => dragging.current && pick(event.clientY)}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
          >
            <div className="perf-rail" />
            {PERFORMANCE_STEPS.map((s) => (
              <span key={s.level} className={`perf-stop ${s.level <= step.level ? 'on' : ''}`} style={{ top: at(s.level), background: s.colour }} />
            ))}
            <span className="perf-thumb" style={{ top: at(step.level), background: step.colour }} />
          </div>
          <div className="perf-labels">
            {[...PERFORMANCE_STEPS].reverse().map((s) => (
              <button key={s.level} className={`perf-label ${s.level === step.level ? 'current' : ''}`} style={{ ['--step' as string]: s.colour }} onClick={() => player.setLevel(s.level)} title={s.detail}>
                <span className="perf-label-name">{s.label}</span>
                <span className="perf-label-detail">{s.detail}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </span>
  )
}

/** Performance Mode's squares along the top of the frame: one per effect source playing, its brightness its strength now. */
export function PerformanceSquares() {
  useObservable(player)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (player.level !== 6) return
    let frame = 0
    const draw = () => {
      const c = canvas.current
      const ctx = c?.getContext('2d')
      if (c && ctx) {
        const { width, height } = c.getBoundingClientRect()
        const dpr = window.devicePixelRatio || 1
        if (c.width !== Math.round(width * dpr) || c.height !== Math.round(height * dpr)) {
          c.width = Math.round(width * dpr)
          c.height = Math.round(height * dpr)
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, width, height)
        const squares = player.squares
        const size = Math.max(10, Math.min(height * 0.09, (width - 16) / Math.max(1, squares.length) - 6))
        squares.forEach((sq, i) => {
          const x = 8 + i * (size + 6)
          ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
          ctx.fillRect(x, 8, size, size)
          ctx.globalAlpha = 0.15 + 0.85 * sq.level
          ctx.fillStyle = sq.colour
          ctx.fillRect(x, 8, size, size)
          ctx.globalAlpha = 1
          ctx.strokeStyle = sq.colour
          ctx.lineWidth = 1
          ctx.strokeRect(x + 0.5, 8.5, size - 1, size - 1)
          if (sq.numeral) {
            // After the 11 colours, a round's numeral in white at 50%: I, II, III…
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
            ctx.font = `600 ${Math.max(7, Math.round(size * (sq.numeral.length > 2 ? 0.34 : 0.48)))}px ui-serif, Georgia, serif`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(sq.numeral, x + size / 2, 8 + size / 2 + 1)
          }
        })
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [player.level])
  if (player.level !== 6) return null
  return <canvas ref={canvas} className="perf-squares" aria-label={`Performance Mode: ${player.squares.length} effect sources`} />
}
