import { useEffect, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { effectsIn, LIBRARY_CATEGORIES, libraryCategoryOf, type LibraryCategory } from '@engine/effects/library'
import type { EffectPreset } from '@engine/effects/presets'
import type { EffectManifest } from '@engine/effects/types'
import { BEAT_EFFECTS, beatFromEffect, describeMoves, type BeatEffect } from '@engine/timeline/beat-effects'
import { addEffect } from '@engine/timeline/effect-edits'
import { EFFECTS, effectById } from '../../../effects/registry'
import { ContextMenu, type MenuEntry } from '../app/ContextMenu'
import { PromptDialog, type PromptRequest } from '../app/Dialogs'
import { Icon } from '../app/Icon'
import { BeatEffectEditor } from '../effects/BeatEffectEditor'
import { BEAT_DRAG_TYPE, EFFECT_DRAG_TYPE, PRESET_DRAG_TYPE, effectsController } from '../effects/effects-controller'
import { tileArt } from '../effects/tile-art'
import { useObservable } from '../state/observable'
import { projectController } from '../state/project-controller'
import { workspaceController } from '../state/workspace'
import { timelineController } from '../timeline/timeline-controller'

/** One thing in the menu: an effect, a beat effect, or a preset you saved. */
type Item = { key: string; name: string; description: string } & ({ kind: 'effect'; effect: EffectManifest } | { kind: 'beat'; beat: BeatEffect; own: boolean } | { kind: 'preset'; preset: EffectPreset })

const effectItem = (effect: EffectManifest): Item => ({ key: `effect:${effect.id}`, name: effect.name, description: effect.description, kind: 'effect', effect })
const beatItem = (beat: BeatEffect, own: boolean): Item => ({ key: `beat:${beat.id}`, name: beat.name, description: beat.description || `${effectById(beat.effectId)?.name ?? 'An effect this version doesn’t have'}: ${describeMoves(beat)} on each hit.`, kind: 'beat', beat, own })
const presetItem = (preset: EffectPreset): Item => ({ key: `preset:${preset.id}`, name: preset.name, description: preset.effects.map((e) => effectById(e.effectId)?.name ?? e.effectId).join(', '), kind: 'preset', preset })

function selectedVideoClips(): string[] {
  const project = projectController.project
  if (!project) return []
  return project.sequence.clips.filter((c) => c.kind === 'video' && timelineController.selection.has(c.id)).map((c) => c.id)
}

/**
 * The effects menu (M6, remade in M19, decision 140): categories as tiles at the left, what's in the one
 * picked at the right. An effect is one thing to drag (onto a clip, an adjustment layer or into
 * Effect Controls, where its presets are); On the Beat holds the ones for Channel Rack channels,
 * with + to make your own. Stars collect in Favourites.
 */
export function EffectsLibraryWindow() {
  useObservable(effectsController)
  useObservable(projectController)
  useObservable(timelineController, ['state'])
  useObservable(workspaceController)
  const [category, setCategory] = useState<LibraryCategory>('beat')
  const [query, setQuery] = useState('')
  const [hovered, setHovered] = useState<Item | null>(null)
  /** The make-your-own editor: what it starts from ('new': nothing). */
  const [editing, setEditing] = useState<BeatEffect | 'new' | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null)
  const [prompt, setPrompt] = useState<PromptRequest | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => void effectsController.loadPresets(), [])

  const own = effectsController.menu.beats
  const favourites = effectsController.menu.favourites
  const channels = projectController.project?.sequence.rack.rows ?? []
  const targets = selectedVideoClips()

  const beats = [...own.map((b) => beatItem(b, true)), ...BEAT_EFFECTS.map((b) => beatItem(b, false))]
  const presets = effectsController.presets.map(presetItem)
  const everything = [...beats, ...EFFECTS.map(effectItem), ...presets]
  const itemsIn = (id: LibraryCategory): Item[] => (id === 'beat' ? beats : id === 'presets' ? presets : id === 'favourites' ? everything.filter((i) => favourites.includes(i.key)) : effectsIn(id).map(effectItem))
  const whereFrom = (item: Item) => LIBRARY_CATEGORIES.find((c) => c.id === (item.kind === 'beat' ? 'beat' : item.kind === 'preset' ? 'presets' : libraryCategoryOf(item.effect)))!.name
  const q = query.trim().toLowerCase()
  const items = q ? everything.filter((i) => `${i.name} ${i.description} ${whereFrom(i)}`.toLowerCase().includes(q)) : itemsIn(category)
  const current = LIBRARY_CATEGORIES.find((c) => c.id === category)!
  const mixed = Boolean(q) || category === 'favourites'

  const pick = (id: LibraryCategory) => {
    setCategory(id)
    setQuery('')
    setEditing(null)
    setHovered(null)
    listRef.current?.scrollTo(0, 0)
  }
  const needClips = () => projectController.showMessage('Select a video clip or adjustment layer first, or drag the effect onto one')
  const channelEntries = (beat: BeatEffect): MenuEntry[] =>
    channels.length === 0 ? [{ label: 'Add channels in the Channel Rack first', disabled: true, onSelect: () => undefined }] : channels.map((row) => ({ label: `Put on ${row.name}`, onSelect: () => void effectsController.putOnChannel(row.id, beat) }))

  /** Double-click: onto the selected clips, or for a beat effect, a choice of channel. */
  const use = (item: Item, event: ReactMouseEvent) => {
    if (item.kind === 'beat') setMenu({ x: event.clientX, y: event.clientY, entries: channelEntries(item.beat) })
    else if (targets.length === 0) needClips()
    else if (item.kind === 'effect') projectController.dispatch(addEffect(targets, item.effect.id))
    else effectsController.applyPreset(item.preset.id, targets)
  }
  const entriesFor = (item: Item): MenuEntry[] => {
    const star: MenuEntry = { label: favourites.includes(item.key) ? 'Take out of Favourites' : 'Add to Favourites', onSelect: () => effectsController.toggleFavourite(item.key) }
    if (item.kind === 'beat') {
      const copy: BeatEffect = { ...item.beat, id: globalThis.crypto.randomUUID(), name: `${item.name} copy`, description: '' }
      return [
        ...channelEntries(item.beat),
        'separator',
        star,
        ...(item.own ? [{ label: 'Edit…', disabled: !effectById(item.beat.effectId), onSelect: () => setEditing(item.beat) }] : []),
        { label: item.own ? 'Duplicate…' : 'Make Your Own from This…', disabled: !effectById(item.beat.effectId), onSelect: () => setEditing(copy) },
        ...(item.own ? (['separator', { label: 'Delete', danger: true, onSelect: () => effectsController.deleteBeat(item.beat.id) }] as MenuEntry[]) : [])
      ]
    }
    if (item.kind === 'effect')
      return [{ label: 'Apply to Selected Clips', disabled: targets.length === 0, onSelect: () => projectController.dispatch(addEffect(targets, item.effect.id)) }, 'separator', ...channelEntries(beatFromEffect(item.effect)), 'separator', star]
    return [
      { label: 'Apply to Selected Clips', disabled: targets.length === 0, onSelect: () => effectsController.applyPreset(item.preset.id, targets) },
      star,
      {
        label: 'Rename…',
        onSelect: () =>
          setPrompt({
            title: 'Rename Preset',
            label: 'Name',
            initial: item.preset.name,
            confirm: 'Rename',
            resolve: (name) => {
              setPrompt(null)
              if (name) void effectsController.renamePreset(item.preset.id, name)
            }
          })
      },
      'separator',
      { label: 'Delete Preset', danger: true, onSelect: () => void effectsController.deletePreset(item.preset.id) }
    ]
  }
  const startDrag = (item: Item, event: DragEvent) => {
    event.dataTransfer.effectAllowed = 'copy'
    if (item.kind === 'preset') return event.dataTransfer.setData(PRESET_DRAG_TYPE, item.preset.id)
    if (item.kind === 'beat') event.dataTransfer.setData(BEAT_DRAG_TYPE, item.beat.id)
    else event.dataTransfer.setData(EFFECT_DRAG_TYPE, item.effect.id)
    // After the browser has taken the drag: changing the page during dragstart can cancel it.
    setTimeout(() => effectsController.setDraggingToRack(true), 0)
  }

  const beatShown = category === 'beat' && !q
  const hint =
    hovered?.description ??
    (beatShown
      ? current.description
      : targets.length > 0
        ? `Double-click puts one on the ${targets.length === 1 ? 'selected clip' : `${targets.length} selected clips`}. Its presets are in Effect Controls.`
        : `${q ? 'Drag one onto a clip.' : current.description} Its presets are in Effect Controls.`)

  return (
    <div className="fx-menu">
      <div className="fx-menu-search">
        <input className="input" placeholder="Search effects" value={query} onChange={(e) => (setQuery(e.target.value), setEditing(null))} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} aria-label="Search effects" />
      </div>
      <div className="fx-menu-body">
        <div className="fx-tiles" role="tablist" aria-label="Effect categories" aria-orientation="vertical">
          {LIBRARY_CATEGORIES.map((c) => {
            const on = c.id === category && !q
            return (
              <button key={c.id} role="tab" aria-selected={on} className={`fx-tile ${on ? 'on' : ''}`} style={{ backgroundImage: tileArt(c.id) }} title={c.description} data-category={c.id} onClick={() => pick(c.id)}>
                <span className="fx-tile-name">{c.name}</span>
                <Icon name="chevronRight" fallback="›" className="fx-tile-chevron" />
              </button>
            )
          })}
        </div>
        {editing ? (
          <BeatEffectEditor
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? null : editing}
            onClose={(saved) => {
              setEditing(null)
              if (saved) setCategory('beat')
            }}
          />
        ) : (
          <div className="fx-list" ref={listRef} role="tabpanel" aria-label={q ? 'Search results' : current.name} onMouseLeave={() => setHovered(null)}>
            {beatShown && (
              <button className="fx-item fx-new" onClick={() => setEditing('new')} onMouseEnter={() => setHovered(null)} title="Pick an effect and a setting, and say how far each hit turns it up or down">
                <span className="fx-star">
                  <Icon name="plus" fallback="+" />
                </span>
                <span className="fx-item-name">Make your own</span>
              </button>
            )}
            {items.map((item) => {
              const starred = favourites.includes(item.key)
              return (
                <div
                  key={item.key}
                  className={`fx-item ${item.kind}`}
                  data-item={item.key}
                  draggable
                  onDragStart={(event) => startDrag(item, event)}
                  onDragEnd={() => effectsController.setDraggingToRack(false)}
                  onDoubleClick={(event) => use(item, event)}
                  onMouseEnter={() => setHovered(item)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setMenu({ x: event.clientX, y: event.clientY, entries: entriesFor(item) })
                  }}
                >
                  <button className={`fx-star ${starred ? 'on' : ''}`} aria-label={`${starred ? 'Take' : 'Add'} ${item.name} ${starred ? 'out of' : 'to'} Favourites`} aria-pressed={starred} onClick={() => effectsController.toggleFavourite(item.key)} onDoubleClick={(e) => e.stopPropagation()}>
                    <Icon name={starred ? 'starOn' : 'star'} fallback={starred ? '★' : '☆'} />
                  </button>
                  <span className="fx-item-name">{item.name}</span>
                  {mixed ? <span className="fx-item-note">{whereFrom(item)}</span> : item.kind === 'beat' && item.own ? <span className="fx-item-note">Yours</span> : item.kind === 'preset' && item.preset.effects.length > 1 ? <span className="fx-item-note">{item.preset.effects.length} effects</span> : null}
                </div>
              )
            })}
            {items.length === 0 && (
              <p className="muted small fx-list-empty">
                {q ? `Nothing matches “${query}”.` : category === 'favourites' ? 'Click the star beside anything and it shows here too.' : 'Set up some effects on a clip, then Save Preset… in Effect Controls.'}
              </p>
            )}
          </div>
        )}
      </div>
      <footer className="fx-menu-foot">
        <span className="muted small">{hint}</span>
        {beatShown && !workspaceController.isOpen('channel-rack') && (
          <button className="button compact" onClick={() => workspaceController.open('channel-rack')}>
            Open Channel Rack
          </button>
        )}
      </footer>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.entries} onClose={() => setMenu(null)} />}
      <PromptDialog request={prompt} />
    </div>
  )
}
