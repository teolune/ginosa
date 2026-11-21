import type { ExportSettings } from '@engine/export/export-settings'
import { secondsToTicks, ticksPerFrame, FRAME_RATES } from '@engine/time'
import { placeMedia, trimClips } from '@engine/timeline/edits'
import { addEffect, setEffectValues } from '@engine/timeline/effect-edits'
import { colourWheelsReference, WHEELS_DEFAULTS } from '../../../effects/colour-wheels/reference'
import { HSL_DEFAULTS, hslSecondaryReference, pickedKey, type HslSecondaryParams } from '../../../effects/hsl-secondary/reference'
import { HUE_CURVES_DEFAULTS, hueCurvesReference } from '../../../effects/hue-curves/reference'
import { readPixels } from '../playback/colour-probe'
import { exporter } from '../playback/exporter'
import { player } from '../playback/player'
import { projectController } from '../state/project-controller'
import { timelineController } from '../timeline/timeline-controller'

/**
 * M16 end to end: an adjustment layer over the patches clip with Colour Wheels → Hue Curves →
 * HSL Secondary (keyed on the third patch), in the preview and in a 10-bit HEVC export read back
 * with FFmpeg, against the CPU maths of the patches as they come in.
 */

type Rgb = [number, number, number]
const s = secondsToTicks
const FRAME = ticksPerFrame(FRAME_RATES['25'])
const XS = [192, 576, 960, 1344, 1728]
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const clamp = (c: Rgb) => c.map((v) => Math.min(1, Math.max(0, v))) as Rgb
const worst = (got: number[][], want: Rgb[]) => Math.max(...got.flatMap((g, i) => g.map((v, k) => Math.abs(v - want[i]![k]!))))
const round = (v: number) => Math.round(v * 10000) / 10000

export async function gradingExportTest() {
  const project = projectController.project!
  const [v1, v2] = project.sequence.tracks.filter((t) => t.kind === 'video').map((t) => t.id) as [string, string]
  const item = projectController.project!.media.find((m) => m.name === 'patches_rec709')
  if (!item) throw new Error('patches_rec709 is missing (npm run test-media)')
  projectController.dispatch(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: s(2), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const readAt = async (frame: number) => {
    timelineController.setPlayhead(frame * FRAME)
    await wait(900)
    return player.lastStill ? await readPixels(player.lastStill, XS.map((x) => [x, 540] as [number, number])) : []
  }
  const under = (await readAt(25)) as Rgb[]
  timelineController.newAdjustmentLayer(v2, 0)
  const layerId = projectController.project!.sequence.clips.find((c) => c.adjustment)!.id
  const layer = () => projectController.project!.sequence.clips.find((c) => c.id === layerId)!
  projectController.dispatch(trimClips({ clipIds: [layerId], edge: 'out', delta: s(2) - layer().duration }))
  for (const id of ['colour-wheels', 'hue-curves', 'hsl-secondary']) projectController.dispatch(addEffect([layerId], id))
  const [wheelsId, curvesId, hslId] = layer().effects.map((e) => e.id) as [string, string, string]
  const wheels = { shadowsHue: 200, shadowsAmount: 35, shadowsLuma: -10, midtonesHue: 60, midtonesAmount: 20, highlightsHue: 30, highlightsAmount: 25, highlightsLuma: -15 }
  const curves = { hueSat: '0.05,0.65 0.55,0.4', hueHue: '0.3,0.56', lumaSat: '0,0.6 1,0.45' }
  const afterCurves = under.map((c) => hueCurvesReference(colourWheelsReference(c, { ...WHEELS_DEFAULTS, ...wheels }), { ...HUE_CURVES_DEFAULTS, ...curves }))
  // The key is picked from the third patch as it is after the curves (as Pick Colour would on the picture).
  const hsl: Partial<HslSecondaryParams> = { ...(pickedKey(afterCurves[2]!, {}) as Partial<HslSecondaryParams>), wheelHue: 120, wheelAmount: 60, saturation: 150, contrast: 20 }
  projectController.dispatch(setEffectValues(layerId, wheelsId, { params: wheels }))
  projectController.dispatch(setEffectValues(layerId, curvesId, { params: curves }))
  projectController.dispatch(setEffectValues(layerId, hslId, { params: hsl as Record<string, string | number | boolean> }))
  const expected = afterCurves.map((c) => hslSecondaryReference(c, { ...HSL_DEFAULTS, ...hsl }))
  const preview = await readAt(25)
  const previewError = worst(preview, expected)
  const settings: ExportSettings = { format: 'hevc10', container: 'mov', bitrateMbps: 40, keyframeSeconds: 1 }
  const path = (await window.ginosa.snapshot.exportPath('grading.mov'))!
  const result = await exporter.run(projectController.project!, settings, path)
  if (!result) throw new Error(exporter.state.kind === 'failed' ? exporter.state.error : `export ${exporter.state.kind}`)
  const rows = (await window.ginosa.snapshot.analyseExport(path, XS))!.rows
  const exportError = Math.max(...[6, 25, 44].map((j) => worst(rows[j]!, expected.map(clamp))))
  // The key really picked the third patch: it changed, the others didn't by HSL Secondary.
  const keyed = expected.map((c, i) => round(Math.max(...c.map((v, k) => Math.abs(v - afterCurves[i]![k]!)))))
  const reasons: string[] = []
  if (!(previewError <= 0.004)) reasons.push(`preview off by ${previewError.toFixed(4)}`)
  if (!(exportError <= 0.006)) reasons.push(`export off by ${exportError.toFixed(4)}`)
  if (!(keyed[2]! > 0.05 && keyed.filter((_, i) => i !== 2).every((v) => v < 0.01))) reasons.push(`HSL Secondary changed the patches by ${keyed.join(', ')}`)
  timelineController.select([layerId], 'replace')
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, frames: rows.length, previewError: round(previewError), exportError: round(exportError), hslChange: keyed, patches: under.map((c, i) => ({ under: c, expected: expected[i]!.map(round), preview: preview[i] })) }
}
