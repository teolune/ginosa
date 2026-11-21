import { useEffect, useRef } from 'react'
import { useObservable } from '../state/observable'
import { drawHistogram, drawParade, drawVectorscope, drawWaveform } from './scopes-draw'
import { scopesController, type ScopeKind } from './scopes-controller'

const KINDS: Array<{ id: ScopeKind; label: string; help: string }> = [
  { id: 'waveform', label: 'Waveform', help: 'Brightness across the picture: left to right as in the picture, 0 to 100 (IRE) bottom to top' },
  { id: 'parade', label: 'Parade', help: 'Red, green and blue waveforms side by side' },
  { id: 'vectorscope', label: 'Vectorscope', help: 'Colour: hue round the circle, saturation out from the middle; boxes are 75% bars, the line is skin tones' },
  { id: 'histogram', label: 'Histogram', help: 'How many pixels at each level, black to white: red, green, blue and luma' }
]

/** One scope's canvas, drawn again when the results (or its size) change. */
function ScopeCanvas({ kind }: { kind: ScopeKind }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const results = scopesController.results
  const { gain } = scopesController
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const draw = () => {
      if (!results) return
      const rows = results.image.height
      if (kind === 'waveform') drawWaveform(canvas, results.waveform, rows, gain)
      else if (kind === 'parade') drawParade(canvas, results.parade, rows, gain)
      else if (kind === 'vectorscope') drawVectorscope(canvas, results.vectors, results.image.width * results.image.height, gain)
      else drawHistogram(canvas, results.histogram, gain)
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [results, gain, kind])
  return <canvas ref={ref} className={`scope-canvas scope-${kind}`} aria-label={kind} />
}

/**
 * Colour Scopes (M16, decision 135): Lumetri Scopes for the Program monitor's picture (its own
 * values, before the display), updating as it plays.
 */
export function ColourScopesWindow() {
  useObservable(scopesController)
  useEffect(() => {
    scopesController.attach(true)
    return () => scopesController.attach(false)
  }, [])
  const shown = KINDS.filter((k) => scopesController.shown[k.id])
  return (
    <div className="scopes-window">
      <div className="scopes-bar">
        {KINDS.map((k) => (
          <button key={k.id} className={`button compact ${scopesController.shown[k.id] ? 'active' : ''}`} aria-pressed={scopesController.shown[k.id]} title={k.help} onClick={() => scopesController.set({ shown: { [k.id]: !scopesController.shown[k.id] } })}>
            {k.label}
          </button>
        ))}
        <span className="spacer" />
        <label className="small muted" title="What the waveform shows">
          Waveform{' '}
          <select className="input compact" value={scopesController.waveMode} onChange={(e) => scopesController.set({ waveMode: e.target.value as 'luma' | 'rgb' })}>
            <option value="luma">Luma</option>
            <option value="rgb">RGB</option>
          </select>
        </label>
        <label className="small muted" title="Brightness of the traces">
          Brightness <input type="range" min={0.5} max={4} step={0.1} value={scopesController.gain} onChange={(e) => scopesController.set({ gain: Number(e.target.value) })} />
        </label>
      </div>
      {!scopesController.results ? (
        <p className="muted small scopes-empty">Waiting for the Program monitor’s picture…</p>
      ) : shown.length === 0 ? (
        <p className="muted small scopes-empty">Turn on a scope above.</p>
      ) : (
        <div className={`scopes-grid n${shown.length}`}>
          {shown.map((k) => (
            <div key={k.id} className="scope-cell">
              <span className="scope-title small muted">{k.label}</span>
              <ScopeCanvas kind={k.id} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
