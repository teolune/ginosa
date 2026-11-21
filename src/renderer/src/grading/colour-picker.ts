import { fromHalf } from '@engine/colour/half'
import { setValues } from '@engine/timeline/keyframe-edits'
import { effectById } from '../../../effects/registry'
import { getGpu } from '../gpu/shared'
import { player } from '../playback/player'
import { Observable } from '../state/observable'
import { projectController } from '../state/project-controller'
import { timelineController } from '../timeline/timeline-controller'

/** The average colour of a square of the picture (display R'G'B', the composite's own values), `half` pixels either side of (x, y). */
export async function sampleSquare(texture: GPUTexture, x: number, y: number, half = 2): Promise<[number, number, number]> {
  const { device } = await getGpu()
  const x0 = Math.min(texture.width - 1, Math.max(0, Math.round(x) - half))
  const y0 = Math.min(texture.height - 1, Math.max(0, Math.round(y) - half))
  const w = Math.min(texture.width - x0, 2 * half + 1)
  const h = Math.min(texture.height - y0, 2 * half + 1)
  const bytesPerRow = 256
  const buffer = device.createBuffer({ size: bytesPerRow * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture, origin: { x: x0, y: y0 } }, { buffer, bytesPerRow }, [w, h])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const data = new Uint16Array(buffer.getMappedRange())
  const sum = [0, 0, 0]
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) for (let k = 0; k < 3; k++) sum[k] = sum[k]! + fromHalf(data[r * (bytesPerRow / 2) + c * 4 + k]!)
  buffer.destroy()
  return sum.map((v) => v / (w * h)) as [number, number, number]
}

/**
 * Pick Colour (M16): Effect Controls asks for a colour for an effect (HSL Secondary's key); the
 * next click on the Program monitor samples the picture there (5 × 5 pixels) and the effect's
 * `pickColour` sets its parameters from it, in one undo step. Esc cancels.
 */
class ColourPicker extends Observable {
  target: { clipId: string; effectId: string } | null = null
  /** The last colour picked (display R'G'B'), for the button's swatch and tests. */
  last: [number, number, number] | null = null

  start(clipId: string, effectId: string): void {
    this.target = this.target?.effectId === effectId ? null : { clipId, effectId }
    this.notify()
  }

  cancel(): void {
    if (!this.target) return
    this.target = null
    this.notify()
  }

  /** A click on the picture at (u, v), each 0–1 across and down. */
  async pickAt(u: number, v: number): Promise<boolean> {
    const target = this.target
    const texture = player.lastStill
    this.target = null
    this.notify()
    if (!target || !texture) return false
    const rgb = await sampleSquare(texture, u * texture.width - 0.5, v * texture.height - 0.5)
    return this.apply(target, rgb)
  }

  /** Sets the effect's parameters from a colour. */
  apply(target: { clipId: string; effectId: string }, rgb: [number, number, number]): boolean {
    const clip = projectController.project?.sequence.clips.find((c) => c.id === target.clipId)
    const effect = clip?.effects.find((e) => e.id === target.effectId)
    const manifest = effect ? effectById(effect.effectId) : undefined
    if (!clip || !effect || !manifest?.pickColour) return false
    this.last = rgb
    const values = manifest.pickColour(rgb, effect.params)
    this.notify()
    return projectController.dispatch(setValues(clip.id, effect.id, values, timelineController.playhead, 'Pick Colour'))
  }
}

export const colourPicker = new ColourPicker()
