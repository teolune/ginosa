import { applyBuiltinPreset, BUILTIN_PREFIX } from '@engine/timeline/builtin-presets'
import { addBeatEffect, BEAT_EFFECTS, beatFromEffect, type BeatEffect } from '@engine/timeline/beat-effects'
import { parseEffectsMenu, type EffectsMenu } from '@engine/effects/library'
import { effectById } from '../../../effects/registry'
import { rackUi } from '../rack/rack-ui'
import { timelineController } from '../timeline/timeline-controller'
import type { EffectInstance, ImageSize } from '@engine/effects/types'
import { parsePresets, type EffectPreset } from '@engine/effects/presets'
import { cloneEffect } from '@engine/effects/params'
import { effectImageSize, pasteEffects } from '@engine/timeline/effect-edits'
import { Observable } from '../state/observable'
import { projectController } from '../state/project-controller'

/** Drag data types for effects and presets (effects menu → timeline, Effect Controls or, for effects, a Channel Rack channel). */
export const EFFECT_DRAG_TYPE = 'application/x-ginosa-effect'
export const PRESET_DRAG_TYPE = 'application/x-ginosa-preset'
export const STACK_DRAG_TYPE = 'application/x-ginosa-stack-effect'
/** A beat effect (M19): effects menu → a Channel Rack channel. */
export const BEAT_DRAG_TYPE = 'application/x-ginosa-beat-effect'

/**
 * Effect UI state that isn't part of the project: which effects are selected in Effect
 * Controls, the effects clipboard, and the preset library (shared by every project).
 */
class EffectsController extends Observable {
  /** Selected effect ids in Effect Controls. */
  selected = new Set<string>()
  clipboard: { effects: EffectInstance[]; size: ImageSize } | null = null
  presets: EffectPreset[] = []
  private loaded = false
  /** The effects menu's favourites and your own beat effects (M19), shared by every project. */
  menu: EffectsMenu = { favourites: [], beats: [] }
  /** Something a Channel Rack channel can take is being dragged: the rack shows where to drop it. */
  draggingToRack = false

  select(ids: string[], mode: 'replace' | 'toggle'): void {
    if (mode === 'replace') this.selected = new Set(ids)
    else for (const id of ids) (this.selected.has(id) ? this.selected.delete(id) : this.selected.add(id))
    this.notify()
  }

  /** Copies effects from a clip (the selected ones, or the whole stack). */
  copy(clipId: string): number {
    const project = projectController.project
    const clip = project?.sequence.clips.find((c) => c.id === clipId)
    if (!project || !clip) return 0
    const chosen = clip.effects.filter((e) => this.selected.size === 0 || this.selected.has(e.id))
    if (chosen.length === 0) return 0
    this.clipboard = { effects: chosen.map((e) => cloneEffect(e)), size: effectImageSize(clip, project.media, project.sequence) }
    this.notify()
    return chosen.length
  }

  paste(clipIds: string[]): void {
    if (!this.clipboard) return
    projectController.dispatch(pasteEffects(clipIds, this.clipboard.effects, this.clipboard.effects.length === 1 ? 'Paste Effect' : 'Paste Effects', undefined, this.clipboard.size))
  }

  // ---- Presets ----------------------------------------------------------------------

  async loadPresets(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    this.presets = parsePresets(await window.ginosa.presets.read())
    this.menu = parseEffectsMenu(await window.ginosa.effectsMenu.read())
    this.notify()
  }

  // ---- The effects menu (M19) ---------------------------------------------------------

  private async saveMenu(menu: EffectsMenu): Promise<void> {
    await this.loadPresets()
    this.menu = menu
    this.notify()
    await window.ginosa.effectsMenu.write({ version: 1, ...menu })
  }

  /** `key`: 'effect:<id>', 'beat:<id>' or 'preset:<id>'. */
  toggleFavourite(key: string): void {
    const { favourites } = this.menu
    void this.saveMenu({ ...this.menu, favourites: favourites.includes(key) ? favourites.filter((f) => f !== key) : [...favourites, key] })
  }

  beat(id: string): BeatEffect | undefined {
    return BEAT_EFFECTS.find((b) => b.id === id) ?? this.menu.beats.find((b) => b.id === id)
  }

  /** Adds one of your own beat effects, or changes the one with its id. */
  saveBeat(beat: BeatEffect): void {
    const beats = this.menu.beats.filter((b) => b.id !== beat.id)
    void this.saveMenu({ ...this.menu, beats: [...beats, beat].sort((a, b) => a.name.localeCompare(b.name)) })
  }

  deleteBeat(id: string): void {
    void this.saveMenu({ favourites: this.menu.favourites.filter((f) => f !== `beat:${id}`), beats: this.menu.beats.filter((b) => b.id !== id) })
  }

  setDraggingToRack(on: boolean): void {
    if (this.draggingToRack === on) return
    this.draggingToRack = on
    this.notify()
  }

  /** Puts a beat effect on a channel and selects its layer (for Effect Controls). The menu stays in front, ready for the next one. */
  putOnChannel(rowId: string, beat: BeatEffect): boolean {
    const command = addBeatEffect(rowId, beat)
    if (!projectController.dispatch(command)) return false
    if (command.clipId) timelineController.select([command.clipId], 'replace')
    rackUi.pickChannel(rowId)
    return true
  }

  /** What a drag carries that a channel can take: a beat effect, or any effect (its main value). */
  droppedBeat(data: DataTransfer): BeatEffect | null {
    if (data.types.includes(BEAT_DRAG_TYPE)) return this.beat(data.getData(BEAT_DRAG_TYPE)) ?? null
    const manifest = data.types.includes(EFFECT_DRAG_TYPE) ? effectById(data.getData(EFFECT_DRAG_TYPE)) : undefined
    return manifest ? beatFromEffect(manifest) : null
  }

  private async savePresets(): Promise<void> {
    await window.ginosa.presets.write({ version: 1, presets: this.presets })
    this.notify()
  }

  /** Saves the selected effects (or the whole stack, or just `only`) as a preset. */
  async savePreset(name: string, clipId: string, only: string | null = null): Promise<void> {
    const project = projectController.project
    const clip = project?.sequence.clips.find((c) => c.id === clipId)
    if (!project || !clip) return
    const effects = clip.effects.filter((e) => (only !== null ? e.id === only : this.selected.size === 0 || this.selected.has(e.id)))
    if (effects.length === 0) throw new Error('There are no effects to save')
    await this.loadPresets()
    this.presets = [
      ...this.presets,
      { id: globalThis.crypto.randomUUID(), name, effects: effects.map((e) => cloneEffect(e)), size: effectImageSize(clip, project.media, project.sequence), createdAt: new Date().toISOString() }
    ].sort((a, b) => a.name.localeCompare(b.name))
    await this.savePresets()
  }

  async renamePreset(id: string, name: string): Promise<void> {
    this.presets = this.presets.map((p) => (p.id === id ? { ...p, name } : p)).sort((a, b) => a.name.localeCompare(b.name))
    await this.savePresets()
  }

  async deletePreset(id: string): Promise<void> {
    this.presets = this.presets.filter((p) => p.id !== id)
    await this.savePresets()
    if (this.menu.favourites.includes(`preset:${id}`)) this.toggleFavourite(`preset:${id}`)
  }

  applyPreset(presetId: string, clipIds: string[]): void {
    if (presetId.startsWith(BUILTIN_PREFIX)) {
      projectController.dispatch(applyBuiltinPreset(clipIds, presetId, timelineController.playhead))
      return
    }
    const preset = this.presets.find((p) => p.id === presetId)
    if (!preset) return
    projectController.dispatch(pasteEffects(clipIds, preset.effects, `Apply Preset “${preset.name}”`, undefined, preset.size))
  }
}

export const effectsController = new EffectsController()
