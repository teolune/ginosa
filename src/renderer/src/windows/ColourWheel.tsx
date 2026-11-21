import type { Clip } from '@engine/project/model'
import type { EffectInstance } from '@engine/effects/types'
import { valueAt } from '@engine/keyframes/properties'
import { setValues } from '@engine/timeline/keyframe-edits'
import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { wheelColour } from '../../../effects/colour-wheels/reference'
import { projectController } from '../state/project-controller'
import { timelineController } from '../timeline/timeline-controller'

/** The wheel's colours round its rim (clockwise from the top, as the hue parameter and the vectorscope). */
function wheelBackground(): string {
  const stops = Array.from({ length: 25 }, (_, i) => {
    const deg = i * 15
    const c = wheelColour(deg).map((v) => Math.round(Math.min(1, Math.max(0, 0.5 + 0.38 * v)) * 255))
    return `rgb(${c.join(',')}) ${deg}deg`
  })
  return `radial-gradient(circle closest-side, rgb(128,128,128) 0%, rgba(128,128,128,0) 100%), conic-gradient(from 0deg, ${stops.join(', ')})`
}

let strokes = 0

/**
 * A colour wheel (M16): drag the puck towards a colour (its angle is the hue, its distance the
 * amount); double-click the wheel to put it back in the middle. Beside it, the luminance slider
 * (double-click: 0). Each drag is one undo step; values that are animated get a keyframe at the
 * playhead, as any value does.
 */
export function ColourWheel({ clip, effect, wheel, locked, label }: { clip: Clip; effect: EffectInstance; wheel: { hue: string; amount: string; luma?: string }; locked: boolean; label: string }) {
  const disc = useRef<HTMLDivElement>(null)
  const slider = useRef<HTMLDivElement>(null)
  const stroke = useRef<string | null>(null)
  const background = useMemo(wheelBackground, [])
  const t = timelineController.playhead - clip.start
  const hue = Number(valueAt(clip, effect.id, wheel.hue, t))
  const amount = Number(valueAt(clip, effect.id, wheel.amount, t))
  const luma = wheel.luma ? Number(valueAt(clip, effect.id, wheel.luma, t)) : 0
  const angle = (((hue % 360) + 360) % 360) * (Math.PI / 180)
  const r = Math.min(1, Math.max(0, amount / 100))
  const set = (values: Record<string, number>, what: string) => projectController.dispatch(setValues(clip.id, effect.id, values, timelineController.playhead, `Change ${label} ${what}`, stroke.current))

  const fromPointer = (event: { clientX: number; clientY: number }) => {
    const box = disc.current!.getBoundingClientRect()
    const dx = (event.clientX - (box.left + box.width / 2)) / (box.width / 2)
    const dy = (event.clientY - (box.top + box.height / 2)) / (box.height / 2)
    const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
    const dist = Math.min(1, Math.hypot(dx, dy))
    set({ [wheel.hue]: Math.round(deg * 10) / 10, [wheel.amount]: Math.round(dist * 1000) / 10 }, 'Colour')
  }
  const onDisc = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (locked || event.button !== 0) return
    stroke.current = `wheel:${++strokes}`
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A test's pointer: nothing to capture.
    }
    fromPointer(event)
  }
  const fromSlider = (event: { clientY: number }) => {
    if (!wheel.luma) return
    const box = slider.current!.getBoundingClientRect()
    const v = Math.min(1, Math.max(-1, 1 - (2 * (event.clientY - box.top)) / box.height))
    set({ [wheel.luma]: Math.round(v * 1000) / 10 }, 'Luminance')
  }
  const onSlider = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (locked || event.button !== 0) return
    stroke.current = `luma:${++strokes}`
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A test's pointer: nothing to capture.
    }
    fromSlider(event)
  }
  const end = () => (stroke.current = null)
  return (
    <div className={`colour-wheel ${locked ? 'disabled' : ''}`}>
      <div
        ref={disc}
        className="colour-wheel-disc"
        style={{ background }}
        role="slider"
        aria-label={`${label} colour`}
        aria-valuetext={`${Math.round(hue)}°, ${Math.round(amount)}%`}
        title="Drag towards a colour; double-click to put it back in the middle"
        onPointerDown={onDisc}
        onPointerMove={(event) => stroke.current?.startsWith('wheel') && fromPointer(event)}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => !locked && set({ [wheel.hue]: 0, [wheel.amount]: 0 }, 'Colour')}
      >
        <span className="colour-wheel-cross" />
        <span className="colour-wheel-puck" style={{ left: `${50 + 50 * r * Math.sin(angle)}%`, top: `${50 - 50 * r * Math.cos(angle)}%` }} />
      </div>
      {wheel.luma && (
        <div
          ref={slider}
          className="colour-wheel-luma"
          role="slider"
          aria-label={`${label} luminance`}
          aria-valuenow={luma}
          title="Luminance: drag up to brighten, down to darken; double-click for 0"
          onPointerDown={onSlider}
          onPointerMove={(event) => stroke.current?.startsWith('luma') && fromSlider(event)}
          onPointerUp={end}
          onPointerCancel={end}
          onDoubleClick={() => !locked && wheel.luma && set({ [wheel.luma]: 0 }, 'Luminance')}
        >
          <span className="colour-wheel-luma-mark" style={{ top: `${50 - luma / 2}%` }} />
        </div>
      )}
      <span className="colour-wheel-readout muted small mono">
        {Math.round(amount) === 0 ? 'Neutral' : `${Math.round(((hue % 360) + 360) % 360)}° · ${Math.round(amount)}%`}
        {wheel.luma ? ` · ${luma > 0 ? '+' : ''}${Math.round(luma)}` : ''}
      </span>
    </div>
  )
}
