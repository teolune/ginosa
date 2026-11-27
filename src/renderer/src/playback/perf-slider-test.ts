import type { ExportSettings } from '@engine/export/export-settings'
import { secondsToTicks } from '@engine/time'
import { setBeatGrid } from '@engine/timeline/audio-edits'
import { applyBuiltinPreset } from '@engine/timeline/builtin-presets'
import { placeMedia } from '@engine/timeline/edits'
import { addLink } from '@engine/timeline/modulation-edits'
import { addRackRows, replaceRackSections, STARTER_ROWS } from '@engine/timeline/rack-edits'
import { modulationController } from '../audio/modulation-controller'
import { mediaController } from '../state/media-controller'
import { projectController } from '../state/project-controller'
import { timelineController as tl } from '../timeline/timeline-controller'
import { exporter } from './exporter'
import { getGpu } from '../gpu/shared'
import { Compositor } from './compositor'
import { ExactRenderer } from './exact-render'
import { LayerBuilder } from './layers'
import { TemporalStore } from './temporal'
import { frameRateOf } from '@engine/project/model'
import { ticksPerFrame } from '@engine/time'
import { player, PERFORMANCE_STEPS, type PerformanceLevel } from './player'

/**
 * M18 "done when": the performance slider on your heaviest case, Datamosh (Freeze & Drift,
 * its Strength on a kick channel at 167 BPM) on your two 4K Apple Log clips cut together
 * (Reference Materials, read only). At each of the six steps: a jump while paused (how long
 * until the picture shows, and whether it caught up), and 4 s of playing (pictures a second,
 * time to render each, dropped frames). Then the slider through the interface, and Performance
 * Mode's squares.
 */

const s = secondsToTicks
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const round = (v: number) => Math.round(v * 100) / 100

export async function perfSliderTest(): Promise<Record<string, unknown>> {
  const run = (command: Parameters<typeof projectController.dispatch>[0]) => {
    if (!projectController.dispatch(command)) throw new Error(`${command.label} failed: ${projectController.lastError}`)
  }
  const files = (await window.ginosa.snapshot.referenceClips()).slice(0, 2)
  if (files.length < 2) throw new Error('The Apple Log clips aren’t in Reference Materials/AppleLogClips')
  await mediaController.importPaths(files, null)
  for (let i = 0; i < 600; i++) {
    const media = projectController.project?.media ?? []
    if (media.length === 2 && media.every((m) => mediaController.playablePath(m))) break
    await wait(500)
  }
  const project = projectController.project!
  const [one, two] = [...project.media].sort((a, b) => a.name.localeCompare(b.name))
  if (!one || !two) throw new Error('The clips never became playable')
  const lengthOf = (m: typeof one) => s(Math.floor((m.info.video?.frameCount ?? 250) / 25) - 0.2)
  const v1 = project.sequence.tracks.find((t) => t.kind === 'video')!.id
  run(placeMedia({ mediaId: one.id, sourceIn: 0, sourceOut: lengthOf(one), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  run(placeMedia({ mediaId: two.id, sourceIn: 0, sourceOut: lengthOf(two), at: lengthOf(one), videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const clips = () => projectController.project!.sequence.clips.filter((c) => c.kind === 'video')
  run(applyBuiltinPreset(clips().map((c) => c.id), 'builtin:mosh-freeze-drift', 0))
  run(setBeatGrid({ bpm: 167, downbeat: 0 }))
  run(addRackRows(STARTER_ROWS))
  const kick = projectController.project!.sequence.rack.rows[0]!
  run(replaceRackSections(Array.from({ length: 8 }, () => ({ bars: 2, cubes: { [kick.id]: [0, 4, 8, 12, 16, 20, 24, 28] } }))))
  for (const c of clips()) {
    const effect = c.effects.find((e) => e.effectId === 'datamosh')!
    run(addLink({ clipId: c.id, effectId: effect.id, param: 'strength' }, kick.modulatorId!, 0))
  }
  modulationController.refresh()
  await wait(1500)

  /**
   * What a second of playing costs at a step, decoding and the graphics card included: 2 s from
   * 2 s rendered as playback would (only the pictures it shows), each waited for to the end.
   */
  const { device } = await getGpu()
  const costPerSecond = async (step: (typeof PERFORMANCE_STEPS)[number]) => {
    const sequence = projectController.project!.sequence
    const frame = ticksPerFrame(frameRateOf(sequence.settings))
    const compositor = new Compositor(device)
    compositor.resize(Math.max(2, Math.round(sequence.settings.width * step.resolution)), Math.max(2, Math.round(sequence.settings.height * step.resolution)))
    const temporal = new TemporalStore(device, Infinity)
    temporal.scale = step.resolution
    temporal.frame = frame
    temporal.mode = 'live'
    const layers = new LayerBuilder(compositor, undefined, undefined, temporal)
    layers.preview = { shownSize: step.shownSize, effects: step.effects }
    const renderer = new ExactRenderer(compositor, layers, (m) => mediaController.playablePath(m))
    const modulation = modulationController.context
    // Warm the decoder and pipelines first.
    await renderer.render(sequence, projectController.project!.media, s(2) - frame, modulation, step.resolution)
    await device.queue.onSubmittedWorkDone()
    const started = performance.now()
    let pictures = 0
    for (let i = 0; i < 50; i++) {
      if (i % step.effectsEvery !== 0) continue
      await renderer.render(sequence, projectController.project!.media, s(2) + i * frame, modulation, step.resolution)
      await device.queue.onSubmittedWorkDone()
      pictures++
    }
    const ms = performance.now() - started
    renderer.close()
    temporal.clear()
    layers.destroy()
    compositor.destroy()
    return { msPerSecondOfPlay: Math.round(ms / 2), msPerPicture: round(ms / pictures) }
  }

  const steps: Array<Record<string, unknown>> = []
  for (const step of PERFORMANCE_STEPS) {
    player.setLevel(step.level)
    // A jump while paused, deep into the first clip (Datamosh's state starts at the clip's start).
    tl.setPlayhead(s(1))
    await wait(50)
    await player.settled()
    player.lastCatchUp = null
    const jumped = performance.now()
    tl.setPlayhead(s(7))
    await wait(0)
    await player.settled()
    const stillMs = performance.now() - jumped
    // Read again (the jump set it; TypeScript still sees the null set above).
    const caughtUp = (player.lastCatchUp as { frames: number } | null)?.frames ?? 0
    // 4 s of playing from 2 s, read every half second.
    tl.setPlayhead(s(2))
    await wait(50)
    await player.settled()
    const readings: Array<{ fps: number; renderMs: number }> = []
    await player.play(1, s(2))
    const started = performance.now()
    let shownBefore = player.framesShown
    while (performance.now() - started < 4200) {
      await wait(500)
      if (performance.now() - started > 700) readings.push({ fps: player.stats.fps, renderMs: player.stats.renderMs })
    }
    const pictures = player.framesShown - shownBefore
    const dropped = player.stats.dropped
    const squares = player.squares.length
    player.stop()
    await wait(300)
    const mean = (k: 'fps' | 'renderMs') => (readings.length ? round(readings.reduce((a, r) => a + r[k], 0) / readings.length) : null)
    const cost = await costPerSecond(step)
    steps.push({ level: step.level, label: step.label, ...cost, stillAfterJumpMs: Math.round(stillMs), caughtUpFrames: caughtUp, picturesPerSecond: mean('fps'), recordMs: mean('renderMs'), pictures, droppedFrames: dropped, squares })
    shownBefore = 0
  }

  // Through the interface: open the slider, pick Performance Mode, see the squares.
  player.setLevel(1)
  await wait(300)
  const button = document.querySelector<HTMLButtonElement>('.perf-button')
  button?.click()
  await wait(200)
  const opened = document.querySelector('.perf-pop') !== null
  const labels = [...document.querySelectorAll<HTMLButtonElement>('.perf-label')]
  labels.find((b) => b.textContent?.startsWith('Performance Mode'))?.click()
  await wait(600)
  const picked = player.level
  tl.setPlayhead(s(3))
  await wait(300)
  await player.settled()
  await wait(400)
  const squaresDrawn = document.querySelector('.perf-squares') !== null
  const reasons: string[] = []
  if (!button) reasons.push('there is no performance button under the preview')
  if (!opened) reasons.push('the slider didn’t open')
  if (picked !== 6) reasons.push(`picking Performance Mode set step ${picked}`)
  if (!squaresDrawn || player.squares.length === 0) reasons.push('Performance Mode drew no squares')
  // Steps 2–5 each cost less a second of playing than the one below. Performance Mode shows every
  // picture (step 5 shows one in four), so it's judged by what each picture costs.
  for (let i = 1; i < steps.length; i++) {
    const unit = steps[i]!['level'] === 6 ? 'msPerPicture' : 'msPerSecondOfPlay'
    const below = Number(steps[i - 1]![unit])
    const here = Number(steps[i]![unit])
    if (!(here < below)) reasons.push(`step ${steps[i]!['level']} costs ${here} (${unit}), not less than step ${steps[i - 1]!['level']}'s ${below}`)
  }
  // From step 3 up, a jump shows at once (no catching up).
  for (const st of steps.slice(2)) if (!(Number(st['stillAfterJumpMs']) < 250)) reasons.push(`at step ${st['level']} a jump took ${st['stillAfterJumpMs']} ms to show`)
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, clips: [one.name, two.name], steps, ui: { opened, picked, squares: player.squares.map((q) => ({ name: q.name, level: round(q.level) })) } }
}

/** Export doesn't change with the slider: the same export at System Default and in Performance Mode. */
export async function perfSliderExportTest(): Promise<Record<string, unknown>> {
  const run = (command: Parameters<typeof projectController.dispatch>[0]) => {
    if (!projectController.dispatch(command)) throw new Error(`${command.label} failed: ${projectController.lastError}`)
  }
  const pattern = projectController.project!.media.find((m) => m.name === 'testsrc_1080p24_h264')
  if (!pattern) throw new Error('testsrc_1080p24_h264 is missing (npm run test-media)')
  const v1 = projectController.project!.sequence.tracks.find((t) => t.kind === 'video')!.id
  run(placeMedia({ mediaId: pattern.id, sourceIn: 0, sourceOut: s(3), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const clip = projectController.project!.sequence.clips.find((c) => c.kind === 'video')!
  run(applyBuiltinPreset([clip.id], 'builtin:mosh-freeze-drift', 0))
  const settings: ExportSettings = { format: 'h264', container: 'mp4', bitrateMbps: 40, keyframeSeconds: 1 }
  const xs = [100, 400, 700, 960, 1300, 1700]
  const exportAt = async (level: PerformanceLevel, name: string) => {
    player.setLevel(level)
    await wait(300)
    const path = (await window.ginosa.snapshot.exportPath(name))!
    if (!(await exporter.run(projectController.project!, settings, path))) throw new Error(exporter.state.kind === 'failed' ? exporter.state.error : `export ${exporter.state.kind}`)
    return (await window.ginosa.snapshot.analyseExport(path, xs))!
  }
  const full = await exportAt(1, 'perf-full.mp4')
  const perf = await exportAt(6, 'perf-mode.mp4')
  player.setLevel(1)
  let worst = 0
  for (let j = 0; j < Math.min(full.rows.length, perf.rows.length); j++)
    for (let i = 0; i < xs.length; i++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(full.rows[j]![i]![c]! - perf.rows[j]![i]![c]!))
  const reasons: string[] = []
  if (full.rows.length !== perf.rows.length) reasons.push(`the exports have ${full.rows.length} and ${perf.rows.length} frames`)
  if (worst !== 0) reasons.push(`the export in Performance Mode differs by ${worst}`)
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, frames: full.rows.length, worstDifference: worst }
}
