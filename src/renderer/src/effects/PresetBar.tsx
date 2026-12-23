import { useState } from 'react'
import { effectLooks, matchingLook, type EffectLook } from '@engine/effects/effect-presets'
import type { EffectInstance, EffectManifest } from '@engine/effects/types'
import type { Clip } from '@engine/project/model'
import { effectImageSize } from '@engine/timeline/effect-edits'
import { applyEffectLook } from '@engine/timeline/effect-looks'
import { ContextMenu, type MenuEntry } from '../app/ContextMenu'
import { PromptDialog, type PromptRequest } from '../app/Dialogs'
import { Icon } from '../app/Icon'
import { useObservable } from '../state/observable'
import { projectController } from '../state/project-controller'
import { effectsController } from './effects-controller'

/**
 * An effect's own presets, at the top of its block in Effect Controls (M19, decision 140): ‹ and ›
 * step through them, the name opens them all. "Custom" once a setting is changed.
 */
export function PresetBar({ clip, effect, manifest, locked }: { clip: Clip; effect: EffectInstance; manifest: EffectManifest; locked: boolean }) {
  useObservable(effectsController)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [prompt, setPrompt] = useState<PromptRequest | null>(null)
  const project = projectController.project
  if (!project) return null
  const looks = effectLooks(effect.effectId, effectImageSize(clip, project.media, project.sequence), effectsController.presets)
  const on = matchingLook(effect, looks)
  const at = on ? looks.indexOf(on) : -1
  const apply = (look: EffectLook) => projectController.dispatch(applyEffectLook(clip.id, effect.id, look))
  const step = (by: 1 | -1) => apply(looks[at < 0 ? (by > 0 ? 0 : looks.length - 1) : (at + by + looks.length) % looks.length]!)
  const entry = (look: EffectLook): MenuEntry => ({ label: `${look === on ? '✓ ' : ''}${look.name}`, onSelect: () => void apply(look) })
  const mine = looks.filter((l) => l.kind === 'user')
  const save = () =>
    setPrompt({
      title: `Save ${manifest.name} Preset`,
      label: 'Name',
      initial: on && on.kind !== 'default' ? `${on.name} 2` : `My ${manifest.name}`,
      confirm: 'Save',
      resolve: (name) => {
        setPrompt(null)
        if (name) void effectsController.savePreset(name, clip.id, effect.id).catch((error: Error) => projectController.showMessage(error.message))
      }
    })
  return (
    <div className="fx-preset-bar">
      <button className="fx-preset-step" disabled={locked || looks.length < 2} title="Previous preset" aria-label={`Previous ${manifest.name} preset`} onClick={() => step(-1)}>
        <Icon name="chevronLeft" fallback="‹" />
      </button>
      <button
        className="fx-preset-name"
        disabled={locked}
        aria-haspopup="menu"
        aria-label={`${manifest.name} preset: ${on?.name ?? 'Custom'}`}
        title={on?.description ?? 'These settings aren’t one of the presets'}
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect()
          setMenu({ x: r.left, y: r.bottom + 4 })
        }}
      >
        <span className={on ? '' : 'custom'}>{on?.name ?? 'Custom'}</span>
        <Icon name="chevronDown" fallback="▾" />
      </button>
      <button className="fx-preset-step" disabled={locked || looks.length < 2} title="Next preset" aria-label={`Next ${manifest.name} preset`} onClick={() => step(1)}>
        <Icon name="chevronRight" fallback="›" />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            ...looks.filter((l) => l.kind !== 'user').map(entry),
            ...(mine.length > 0 ? (['separator', ...mine.map(entry)] as MenuEntry[]) : []),
            'separator',
            { label: 'Save as Preset…', onSelect: save },
            ...(on?.kind === 'user' ? [{ label: `Delete “${on.name}”`, danger: true, onSelect: () => void effectsController.deletePreset(on.key.slice('user:'.length)) }] : [])
          ]}
        />
      )}
      <PromptDialog request={prompt} />
    </div>
  )
}
