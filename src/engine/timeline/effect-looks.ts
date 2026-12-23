import { effectById } from '../../effects/registry'
import type { EffectLook } from '../effects/effect-presets'
import { CommandError } from '../project/commands'
import { effectImageSize } from './effect-edits'
import { sanitiseValue } from '../effects/params'
import { timelineCommand, type TimelineCommand } from './edits'
import { assertUnlocked, findClip, findTrack } from './timeline'

/**
 * Applies one of an effect's presets (Effect Controls' preset menu, M19): one undo step that sets
 * every setting. Keyframed settings keep their keyframes (a message names them), and links to
 * the music stay, moving from the new values.
 */
export function applyEffectLook(clipId: string, effectId: string, look: EffectLook): TimelineCommand {
  return timelineCommand(`Preset “${look.name}”`, (draft, command) => {
    const clip = findClip(draft.sequence, clipId)
    assertUnlocked(findTrack(draft.sequence, clip.trackId))
    const effect = clip.effects.find((e) => e.id === effectId)
    if (!effect) throw new CommandError('That effect is no longer on the clip')
    const manifest = effectById(effect.effectId)
    if (!manifest) throw new CommandError('This effect is missing from this version of ginosa')
    const size = effectImageSize(clip, draft.media, draft.sequence)
    const kept: string[] = []
    const keyframed = (param: string) => (effect.keyframes[param]?.length ?? 0) > 0
    for (const spec of manifest.params) {
      const value = look.params[spec.id]
      if (value === undefined) continue
      if (keyframed(spec.id)) kept.push(spec.label)
      else effect.params[spec.id] = sanitiseValue(spec, value, size)
    }
    if (look.mix !== null) {
      if (keyframed('mix')) kept.push('Mix')
      else effect.mix = look.mix
    }
    effect.blendMode = look.blendMode
    if (kept.length > 0) command.notice = `${kept.join(', ')} kept ${kept.length === 1 ? 'its' : 'their'} keyframes.`
  })
}
