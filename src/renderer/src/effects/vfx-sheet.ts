import { effectLooks } from '@engine/effects/effect-presets'
import { secondsToTicks } from '@engine/time'
import { setBeatGrid } from '@engine/timeline/audio-edits'
import { placeMedia } from '@engine/timeline/edits'
import { addEffect, removeEffects } from '@engine/timeline/effect-edits'
import { applyEffectLook } from '@engine/timeline/effect-looks'
import { effectById } from '../../../effects/registry'
import { getGpu } from '../gpu/shared'
import { player } from '../playback/player'
import { readPicture } from '../playback/vfx-gpu-test'
import { projectController } from '../state/project-controller'
import { timelineController } from '../timeline/timeline-controller'

/**
 * M19 part 2, to be looked at rather than measured: the same moment of a clip with each new effect and
 * each of its presets, drawn over the window for the snapshot.
 */
const SHEETS = [
  ['rgb-split', 'glow', 'vhs', 'strobe'],
  ['pixel-sort', 'shake', 'echo'],
  ['blob-tracking']
]

export async function vfxSheet(which: number): Promise<Record<string, unknown>> {
  const s = secondsToTicks
  const sequence = () => projectController.project!.sequence
  const media = projectController.project!.media.find((m) => m.kind === 'video')
  if (!media) throw new Error('there’s no clip in Reference Materials')
  const v1 = sequence().tracks.find((t) => t.kind === 'video')!.id
  projectController.dispatch(placeMedia({ mediaId: media.id, sourceIn: 0, sourceOut: s(4), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  projectController.dispatch(setBeatGrid({ bpm: 120, downbeat: 0, beatsPerBar: 4 }))
  const clipId = sequence().clips[0]!.id
  const { device } = await getGpu()
  const sheet = document.createElement('canvas')
  sheet.width = window.innerWidth * devicePixelRatio
  sheet.height = window.innerHeight * devicePixelRatio
  sheet.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999;background:#000'
  const c = sheet.getContext('2d')!
  const { width, height } = sequence().settings
  const list = SHEETS[which]!.flatMap((id) => effectLooks(id, { width, height }).map((look) => ({ id, look })))
  const columns = [5, 4, 3][which]!
  const rows = Math.ceil((list.length + (which === 1 ? 4 : 1)) / columns)
  const cell = { w: sheet.width / columns, h: sheet.height / rows }
  const draw = async (index: number, label: string, at = 2) => {
    timelineController.setPlayhead(s(at))
    await player.settled()
    const texture = player.lastStill!
    const pixels = await readPicture(device, texture)
    const image = new ImageData(Uint8ClampedArray.from(pixels, (v) => v * 255), texture.width, texture.height)
    const k = Math.min((cell.w - 8) / image.width, (cell.h - 36) / image.height)
    const [x, y] = [(index % columns) * cell.w, Math.floor(index / columns) * cell.h]
    c.drawImage(await createImageBitmap(image), x + 4, y + 30, image.width * k, image.height * k)
    c.fillStyle = '#e5dcf5'
    c.font = '20px -apple-system'
    c.fillText(label, x + 8, y + 22)
  }
  await draw(0, 'As shot')
  // Echo's copies come from before: the moments they were made, to compare.
  if (which === 1) for (const [i, at] of [0.4, 1, 1.6].entries()) await draw(list.length + 1 + i, `As shot, ${(2 - at).toFixed(1)} s earlier`, at)
  for (const [i, { id, look }] of list.entries()) {
    projectController.dispatch(addEffect([clipId], id))
    const effect = sequence().clips[0]!.effects[0]!
    projectController.dispatch(applyEffectLook(clipId, effect.id, look))
    await draw(i + 1, `${effectById(id)!.name}: ${look.name}`)
    projectController.dispatch(removeEffects(clipId, [effect.id]))
  }
  document.body.append(sheet)
  return { verdict: 'look', clip: media.name, pictures: list.length }
}
