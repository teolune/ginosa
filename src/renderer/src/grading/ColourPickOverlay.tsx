import { useEffect } from 'react'
import { useObservable } from '../state/observable'
import { colourPicker } from './colour-picker'

/** Over the Program monitor while Pick Colour waits (M16): a click picks the colour there; Esc cancels. */
export function ColourPickOverlay() {
  useObservable(colourPicker)
  const active = colourPicker.target !== null
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      colourPicker.cancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active])
  if (!active) return null
  return (
    <div
      className="colour-pick-overlay"
      role="button"
      aria-label="Pick a colour"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        void colourPicker.pickAt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
      }}
    >
      <span className="colour-pick-hint small">Click a colour in the picture · Esc cancels</span>
    </div>
  )
}
