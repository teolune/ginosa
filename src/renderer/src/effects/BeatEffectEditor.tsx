import { useState } from 'react'
import { effectsIn, LIBRARY_CATEGORIES } from '@engine/effects/library'
import type { EffectManifest } from '@engine/effects/types'
import { amountFromPercent, beatFromEffect, beatProblem, beatSettings, beatTravel, describeMoves, percentFromAmount, restValue, startMove, type BeatEffect, type BeatMove } from '@engine/timeline/beat-effects'
import { effectById } from '../../../effects/registry'
import { effectsController } from './effects-controller'

/** A setting with its heading, for a menu. */
function SettingMenu({ manifest, value, taken, onChange }: { manifest: EffectManifest; value: string; taken: readonly string[]; onChange(param: string): void }) {
  const settings = beatSettings(manifest)
  const groups = [...new Set(settings.map((s) => s.group))]
  const option = (s: (typeof settings)[number]) => (
    <option key={s.param} value={s.param} disabled={s.param !== value && taken.includes(s.param)}>
      {s.label}
    </option>
  )
  return (
    <select className="input compact" aria-label="Setting" value={value} onChange={(e) => onChange(e.target.value)}>
      {groups.map((group) => (group === null ? settings.filter((s) => s.group === null).map(option) : <optgroup key={group} label={group}>{settings.filter((s) => s.group === group).map(option)}</optgroup>))}
    </select>
  )
}

const signed = (v: number, unit: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Number(Math.abs(v).toFixed(2))}${unit}`

/** One setting the beat moves: which, how far up or down (a share of its travel), and where it rests. */
function MoveRow({ manifest, beat, move, onMove, onRest, onRemove, onParam }: { manifest: EffectManifest; beat: BeatEffect; move: BeatMove; onMove(amount: number): void; onRest(value: number): void; onRemove: (() => void) | null; onParam(param: string): void }) {
  const setting = beatSettings(manifest).find((s) => s.param === move.param)
  const rest = restValue(manifest, beat, move.param)
  const percent = Math.round(percentFromAmount(manifest, move.param, rest, move.amount))
  const travel = beatTravel(manifest, move.param, rest)
  const unit = setting?.unit ?? ''
  // Where a full hit takes it: a move past the end of the range stays at the end for longer.
  const goal = rest + move.amount
  const end = Math.min(rest + travel.up, Math.max(rest - travel.down, goal))
  const setPercent = (p: number) => onMove(amountFromPercent(manifest, move.param, rest, p))
  return (
    <div className="beat-move">
      <div className="beat-move-head">
        <SettingMenu manifest={manifest} value={move.param} taken={beat.moves.map((m) => m.param)} onChange={onParam} />
        <span className="spacer" />
        {onRemove && (
          <button className="channel-unlink" aria-label={`Don’t move ${setting?.label ?? move.param}`} title="Take this setting out" onClick={onRemove}>
            ×
          </button>
        )}
      </div>
      <div className="beat-move-slide">
        <input type="range" min={travel.down > 0 ? -100 : 0} max={travel.up > 0 ? 100 : 0} step={1} value={percent} aria-label={`How far ${setting?.label ?? move.param} goes on each hit, in %`} onChange={(e) => setPercent(Number(e.target.value))} onDoubleClick={() => setPercent(travel.up > 0 ? 50 : -50)} />
        <span className="muted small">{travel.down > 0 ? 'Down' : ''}</span>
        <span className="beat-percent mono">{signed(percent, '%')}</span>
        <span className="muted small beat-up">{travel.up > 0 ? 'Up' : ''}</span>
      </div>
      <div className="beat-move-values">
        <label className="muted small">
          Rests at{' '}
          <input
            key={`${move.param}:${rest}`}
            className="input compact beat-rest mono"
            type="number"
            step="any"
            defaultValue={rest}
            aria-label={`${setting?.label ?? move.param} between hits`}
            onBlur={(e) => onRest(Number(e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          {unit}
        </label>
        <span className="beat-goes small">
          <b>{signed(move.amount, unit)}</b> → {Number(end.toFixed(2))}
          {unit}
          {end !== goal && ', held'}
        </span>
      </div>
    </div>
  )
}

/**
 * Make your own beat effect (M19, decision 140): pick an effect, pick a setting, say how far each hit
 * turns it up or down. Saved for every project, and dragged onto a channel like the rest.
 */
export function BeatEffectEditor({ initial, onClose }: { initial: BeatEffect | null; onClose(saved: BeatEffect | null): void }) {
  const [beat, setBeat] = useState<BeatEffect>(() => initial ?? { ...beatFromEffect(effectById('basic-correction')!), id: globalThis.crypto.randomUUID(), name: '', description: '' })
  const manifest = effectById(beat.effectId)
  if (!manifest) return null
  const problem = beatProblem(beat) ?? (beat.name.trim() ? null : 'Give it a name')
  const editing = initial !== null && effectsController.menu.beats.some((b) => b.id === initial.id)

  const pickEffect = (id: string) => {
    const next = effectById(id)
    if (!next) return
    const { rest, moves } = beatFromEffect(next)
    setBeat({ ...beat, effectId: id, rest, moves })
  }
  /** Changes which setting move `index` is (or adds one), taking with it where the setting should rest. */
  const pickParam = (index: number, param: string) => {
    const start = startMove(manifest, param)
    const old = beat.moves[index]
    const rest = { ...beat.rest }
    if (old) delete rest[old.param]
    const moves = [...beat.moves]
    moves[index] = start.move
    setBeat({ ...beat, rest: { ...rest, ...start.rest }, moves })
  }
  const next = beatSettings(manifest).find((s) => !beat.moves.some((m) => m.param === s.param))

  return (
    <div className="beat-editor" role="dialog" aria-label={editing ? `Edit ${initial?.name}` : 'Make your own beat effect'} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose(null))}>
      <div className="beat-editor-scroll">
        <h3 className="beat-editor-title">{editing ? 'Edit Yours' : 'Make Your Own'}</h3>
        <label className="beat-field">
          <span className="muted small">Name</span>
          <input className="input" autoFocus placeholder="Exposure Up" value={beat.name} onChange={(e) => setBeat({ ...beat, name: e.target.value })} aria-label="Name" />
        </label>
        <label className="beat-field">
          <span className="muted small">Effect</span>
          <select className="input" value={beat.effectId} onChange={(e) => pickEffect(e.target.value)} aria-label="Effect">
            {LIBRARY_CATEGORIES.map((c) => {
              const effects = effectsIn(c.id)
              return effects.length === 0 ? null : (
                <optgroup key={c.id} label={c.name}>
                  {effects.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>
        </label>
        <div className="muted small beat-moves-label">On each hit</div>
        {beat.moves.map((move, index) => (
          <MoveRow
            key={move.param}
            manifest={manifest}
            beat={beat}
            move={move}
            onMove={(amount) => setBeat({ ...beat, moves: beat.moves.map((m, i) => (i === index ? { ...m, amount } : m)) })}
            onRest={(value) => {
              if (!Number.isFinite(value)) return
              // The hit keeps the same share of the way from the new resting value.
              const percent = percentFromAmount(manifest, move.param, restValue(manifest, beat, move.param), move.amount)
              const spec = manifest.params.find((p) => p.id === move.param)
              const clean = move.param === 'mix' ? Math.min(100, Math.max(0, value)) : spec?.type === 'number' ? Math.min(spec.max, Math.max(spec.min, value)) : spec?.type === 'steps' ? Math.min(spec.steps.length - 1, Math.max(0, Math.round(value))) : value
              setBeat({ ...beat, rest: { ...beat.rest, [move.param]: clean }, moves: beat.moves.map((m, i) => (i === index ? { ...m, amount: amountFromPercent(manifest, m.param, clean, percent) } : m)) })
            }}
            onRemove={beat.moves.length > 1 ? () => setBeat({ ...beat, rest: Object.fromEntries(Object.entries(beat.rest).filter(([id]) => id !== move.param)), moves: beat.moves.filter((_, i) => i !== index) }) : null}
            onParam={(param) => pickParam(index, param)}
          />
        ))}
        {next && (
          <button className="button compact beat-add" onClick={() => pickParam(beat.moves.length, next.param)}>
            + Another setting
          </button>
        )}
      </div>
      <div className="beat-editor-actions">
        <span className="muted small beat-problem">{problem ?? describeMoves(beat)}</span>
        <button className="button compact" onClick={() => onClose(null)}>
          Cancel
        </button>
        <button
          className="button compact primary"
          disabled={problem !== null}
          onClick={() => {
            const saved = { ...beat, name: beat.name.trim() }
            effectsController.saveBeat(saved)
            onClose(saved)
          }}
        >
          Save
        </button>
      </div>
    </div>
  )
}
