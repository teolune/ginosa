import { useEffect, useState } from 'react'
import { MATTE_QUALITY_LABELS, matteClip, matteKeyTime } from '@engine/matting/mattes'
import type { Mask, MaskShape, MatteQuality, MatteRough } from '@engine/masks/types'
import { frameRateOf, type Project } from '@engine/project/model'
import { formatTimecode } from '@engine/time'
import { setMatte } from '@engine/timeline/mask-edits'
import { clipEnd } from '@engine/timeline/timeline'
import { matteController, type MatteState } from '../playback/matte-controller'
import { useObservable } from '../state/observable'
import { projectController } from '../state/project-controller'
import { timelineController as tl } from '../timeline/timeline-controller'

/**
 * An AI Matte's settings in the Masks window (M17): the clip it follows and the frame it's
 * outlined on (Outline Here), its rough shape's kind, its quality, Show Outline (SAM 2.1's
 * outline on the Program monitor), Make Matte, and how the matte is coming along.
 */

const ROUGH_LABELS: Record<MatteRough, string> = { rectangle: 'Rectangle', ellipse: 'Ellipse', path: 'Pen path' }

const STAGES: Record<Extract<MatteState, { kind: 'making' }>['stage'], string> = {
  rendering: 'starting',
  loading: 'loading MatAnyone 2',
  outline: 'outlining with SAM 2.1',
  matting: 'following the person',
  encoding: 'writing the matte'
}

/** The clip an AI Matte would follow: the selected video clip, else the topmost one at the playhead. */
export function clipForMatte(project: Project): string | null {
  const sequence = project.sequence
  const usable = (id: string) => sequence.clips.find((c) => c.id === id && c.kind === 'video' && !c.adjustment)
  for (const id of tl.selection) if (usable(id)) return id
  const order = sequence.tracks.filter((t) => t.kind === 'video' && t.visible).map((t) => t.id)
  const under = sequence.clips.filter((c) => c.kind === 'video' && !c.adjustment && c.start <= tl.playhead && clipEnd(c) > tl.playhead)
  under.sort((a, b) => order.indexOf(b.trackId) - order.indexOf(a.trackId))
  return under[0]?.id ?? null
}

export function MatteStatus({ shape }: { shape: MaskShape }) {
  useObservable(matteController)
  const [setup, setSetup] = useState<{ running: boolean; line: string } | null>(null)
  useEffect(() => {
    void matteController.refreshStatus()
  }, [])
  const state = matteController.stateOf(shape)
  const rough = <span className="muted"> The rough shape stands in meanwhile.</span>
  let body: React.ReactNode
  switch (state.kind) {
    case 'ready':
      body = (
        <span>
          Matte ready: {state.frames} frames{state.seconds ? `, made in ${Math.round(state.seconds)} s` : ''}.
          {state.outline && state.outline.score < 0.8 ? <span className="muted"> SAM 2.1 wasn’t sure of its outline ({Math.round(state.outline.score * 100)}%): check it with Show Outline.</span> : null}
        </span>
      )
      break
    case 'none':
      body = <span>No matte yet.{rough}</span>
      break
    case 'waiting':
      body = <span>Waiting to make the matte.{rough}</span>
      break
    case 'making':
      body = (
        <>
          <progress max={1} value={state.fraction} />
          <span>
            Making the matte ({STAGES[state.stage]}{state.stage === 'matting' ? `, ${state.done} of ${state.frames} frames` : ''}), {Math.round(state.fraction * 100)}%.{rough}
          </span>
        </>
      )
      break
    case 'failed':
      body = (
        <>
          <span>The matte wasn’t made: {state.error}</span>
          <button className="button compact" onClick={() => matteController.retry(shape)}>
            Try Again
          </button>
        </>
      )
      break
    case 'unavailable':
      body = (
        <>
          <span>AI mattes need MatAnyone 2 and SAM 2.1 set up on this Mac.{rough}</span>
          <button
            className="button compact"
            disabled={setup?.running}
            title="Sets up Python, PyTorch, MatAnyone 2 and SAM 2.1 in .matting/ in the ginosa folder (about 750 MB), as npm run matting-setup does"
            onClick={() => {
              setSetup({ running: true, line: 'Starting…' })
              void matteController.setUp((line) => setSetup({ running: true, line })).then((code) => setSetup({ running: false, line: code === 0 ? 'AI matting is set up.' : 'The setup didn’t work (the last line is above).' }))
            }}
          >
            Set Up AI Matting
          </button>
          {setup && <span className="muted small">{setup.line}</span>}
        </>
      )
      break
  }
  return (
    <div className={`bake-status bake-${state.kind === 'making' ? 'baking' : state.kind}`} role="status">
      {body}
    </div>
  )
}

export function MatteSettings({ mask, shape }: { mask: Mask; shape: MaskShape }) {
  useObservable(matteController)
  const project = projectController.project!
  const settings = shape.matte
  if (!settings) return null
  const sequence = project.sequence
  const clip = matteClip(sequence, shape)
  const dispatch = projectController.dispatch.bind(projectController)
  const rate = frameRateOf(sequence.settings)
  const keyTime = clip ? matteKeyTime(sequence, clip, settings) : null
  const onClip = clip ? tl.playhead >= clip.start && tl.playhead < clipEnd(clip) : false
  const state = matteController.stateOf(shape)
  const showing = matteController.showing?.shapeId === shape.id ? matteController.showing : null
  const making = state.kind === 'making' || state.kind === 'waiting'
  return (
    <div className="matte-settings">
      <div className="matte-row">
        <span className="muted small">Follows</span>
        <span>{clip ? clip.name : 'its clip, which is gone'}</span>
        {keyTime !== null && (
          <button className="link-button small" title="Move the playhead to the frame it’s outlined on" onClick={() => tl.setPlayhead(keyTime)}>
            outlined at {formatTimecode(keyTime, rate)}
          </button>
        )}
        <span className="spacer" />
        <button className="button compact" disabled={!onClip} title={onClip ? 'Outline the person on the frame at the playhead instead' : 'Move the playhead onto its clip first'} onClick={() => dispatch(setMatte(mask.id, shape.id, { at: tl.playhead }))}>
          Outline Here
        </button>
      </div>
      <div className="matte-row">
        <label className="small">
          Rough shape{' '}
          <select className="input compact" value={settings.rough} onChange={(e) => dispatch(setMatte(mask.id, shape.id, { rough: e.target.value as MatteRough }))}>
            {(Object.keys(ROUGH_LABELS) as MatteRough[]).map((r) => (
              <option key={r} value={r}>
                {ROUGH_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="small" title="How finely the matte is worked out: its frames’ shortest side. On the M5: Fast about 9 frames a second, Standard about 4, Best about 1.">
          Quality{' '}
          <select className="input compact" value={settings.quality} onChange={(e) => dispatch(setMatte(mask.id, shape.id, { quality: e.target.value as MatteQuality }))}>
            {(Object.keys(MATTE_QUALITY_LABELS) as MatteQuality[]).map((q) => (
              <option key={q} value={q}>
                {MATTE_QUALITY_LABELS[q]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="matte-row">
        <button
          className="button compact"
          disabled={!clip || showing?.busy}
          title="SAM 2.1’s outline of the person inside the rough shape, on the frame it’s outlined on, drawn on the Program monitor"
          onClick={() => {
            if (showing && !showing.busy) return matteController.hideOutline()
            if (keyTime !== null) tl.setPlayhead(keyTime)
            void matteController.showOutline(mask.id, shape.id)
          }}
        >
          {showing?.busy ? 'Outlining…' : showing ? 'Hide Outline' : 'Show Outline'}
        </button>
        {settings.auto && making ? (
          <button className="button compact" title="Stop making the matte (the rough shape stays)" onClick={() => dispatch(setMatte(mask.id, shape.id, { auto: false }))}>
            Stop
          </button>
        ) : (
          <button
            className="button compact primary"
            disabled={!clip || state.kind === 'ready'}
            title="Follow the person through the whole clip (MatAnyone 2). From then on it’s made again after edits that change it."
            onClick={() => (settings.auto ? matteController.retry(shape) : dispatch(setMatte(mask.id, shape.id, { auto: true })))}
          >
            Make Matte
          </button>
        )}
        {showing?.error && <span className="small error-text">{showing.error}</span>}
      </div>
      <MatteStatus shape={shape} />
      <p className="muted small mask-hint">MatAnyone 2 and its model are for non-commercial use only (S-Lab License 1.0); SAM 2.1 is Apache-2.0.</p>
    </div>
  )
}
