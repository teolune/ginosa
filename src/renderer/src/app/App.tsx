import { useEffect, useState } from 'react'
import { automationTest } from '../automation/automation-test'
import { automationEditorTest } from '../automation/editor-test'
import { tempoAutomationTest } from '../automation/tempo-test'
import { automationTogetherTest } from '../automation/together-test'
import { tabsTest } from './tabs-test'
import { channelWindowTest } from '../rack/channel-test'
import { addTrack, renameTrack, setSequenceSettings, setTrackFlag } from '@engine/project/commands'
import { createBin, moveToBin, setMarks } from '@engine/project/media-commands'
import { secondsToTicks } from '@engine/time'
import { addCrossDissolveAt, addFrameHold, addMarker, placeMedia, setClipProperties, setClipSpeed, splitClips } from '@engine/timeline/edits'
import { player } from '../playback/player'
import { runSyncTest } from '../playback/sync-test'
import { buildSpeedTimeline, runSpeedTest } from '../playback/speed-test'
import { exportColourTest, exportEffectsTest, exportSpeedTest, exportSyncTest } from '../playback/export-test'
import { exporter } from '../playback/exporter'
import { buildKeyframeTimeline, exportKeyframesTest, exportRampSyncTest } from '../playback/keyframe-test'
import { analysisTest } from '../audio/analysis-test'
import { modulationTest } from '../audio/modulation-test'
import { analysisController } from '../audio/analysis-controller'
import { modulationUi } from '../audio/modulation-ui'
import { keyframeController } from '../keyframes/keyframe-controller'
import { addEffect, setEffectValues } from '@engine/timeline/effect-edits'
import { applyBuiltinPreset } from '@engine/timeline/builtin-presets'
import { vfxSheet } from '../effects/vfx-sheet'
import { beatEffectsTest, effectsMenuTest } from '../effects/effects-menu-test'
import { runEffectGpuTest } from '../playback/effect-gpu-test'
import { runMaskGpuTest } from '../playback/mask-gpu-test'
import { runMatteGpuTest } from '../playback/matte-gpu-test'
import { aiMatteRealTest, aiMatteTest, aiMatteUiTest } from '../playback/ai-matte-test'
import { perfSliderExportTest, perfSliderTest } from '../playback/perf-slider-test'
import { runColourLightGpuTest } from '../playback/colour-light-gpu-test'
import { runVfxGpuTest } from '../playback/vfx-gpu-test'
import { runGradientMapGpuTest } from '../playback/gradient-map-gpu-test'
import { runLookLutGpuTest } from '../playback/look-lut-gpu-test'
import { runDatamoshGpuTest } from '../playback/datamosh-gpu-test'
import { datamoshExportTest } from '../playback/datamosh-export-test'
import { datamoshBakeTest } from '../playback/datamosh-bake-test'
import { syncTest } from '../multicam/sync-test'
import { multicamUi } from '../multicam/multicam-ui'
import { multicamAutoTest } from '../multicam/multicam-auto-test'
import { runGradingGpuTest } from '../grading/grading-gpu-test'
import { gradingExportTest } from '../grading/grading-export-test'
import { gradingUiTest } from '../grading/grading-ui-test'
import { multicamTest } from '../multicam/multicam-test'
import { datamoshFootage } from '../playback/datamosh-footage'
import { effectsPerf } from '../playback/effects-perf'
import { lookLutExportTest } from '../playback/look-lut-export-test'
import { buildGradientUi } from '../gradients/gradient-demo'
import { runGradientFidelity } from '../gradients/fidelity-test'
import { runGrainGpuTest } from '../playback/grain-gpu-test'
import { grainExportTest } from '../playback/grain-export-test'
import { posterizeTest } from '../playback/posterize-test'
import { buildRackUi } from '../rack/rack-demo'
import { rackDetectTest } from '../rack/detect-test'
import { detectBench } from '../rack/detect-bench'
import { catchUpPerf } from '../playback/catchup-perf'
import { heavyTest } from '../playback/heavy-test'
import { colourLightExportTest } from '../playback/colour-light-export-test'
import { buildColourLightUi } from '../effects/colour-light-demo'
import { buildGrainUi } from '../effects/grain-demo'
import { runFeedbackGpuTest } from '../playback/feedback-gpu-test'
import { feedbackTest } from '../playback/feedback-test'
import { renderCacheDemo } from '../render-cache/render-cache-demo'
import { renderCache } from '../render-cache/render-cache'
import { maskTest } from '../masks/mask-test'
import { buildFollowUi, buildMaskUiTimeline } from '../masks/mask-ui-demo'
import { sourcePlayer } from '../playback/source-player'
import { openMedia } from '../playback/sources'
import { probePatches, readPixels } from '../playback/colour-probe'
import { appleLogToRec709 } from '@engine/colour/colour'
import { hdrToSdr } from '@shared/colour/hdr-to-sdr'
import { effectiveColour } from '@engine/project/media'
import { RULER_HEIGHT, layoutRows, timeToX } from '../timeline/geometry'
import { TimelineInteraction } from '../timeline/interaction'
import type { MenuCommand, MenuState } from '@shared/ipc'
import { mediaController } from '../state/media-controller'
import { projectController } from '../state/project-controller'
import { useObservable } from '../state/observable'
import { workspaceController } from '../state/workspace'
import { timelineController } from '../timeline/timeline-controller'
import { timelinePerf, waveformAt } from '../timeline/timeline-perf'
import { Workspace } from '../workspace/Workspace'
import { ControlPanel } from '../control-panel/ControlPanel'
import { controlPanelTest } from '../control-panel/control-panel-test'
import { ErrorToast, PromptDialog, RecoveryDialog, WarningDialog, type PromptRequest } from './Dialogs'
import { confirmKeyframeRemoval, warnings } from './warnings'
import { StartScreen } from './StartScreen'
import { TitleBar } from './TitleBar'

function isEditingText(): boolean {
  const element = document.activeElement
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable)
}

function menuState(): MenuState {
  const history = projectController.historyView
  return {
    hasProject: projectController.project !== null,
    tabCount: projectController.tabs.length,
    dirty: projectController.isDirty,
    undoLabel: history?.undoLabel ?? null,
    redoLabel: history?.redoLabel ?? null,
    windows: workspaceController.specs.map((spec) => ({
      id: spec.id,
      title: spec.title,
      shortcut: spec.shortcut,
      open: workspaceController.isOpen(spec.id)
    })),
    workspaces: workspaceController.names,
    activeWorkspace: workspaceController.activeName,
    recent: projectController.recent
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A small edit for the timeline snapshot: linked clips, a still on V2, a song, a cut, markers. */
async function buildSnapshotTimeline(): Promise<void> {
  const project = projectController.project
  if (!project) return
  const byName = (name: string) => project.media.find((m) => m.name === name)
  const tracks = project.sequence.tracks
  const [v1, v2] = tracks.filter((t) => t.kind === 'video')
  const [a1, a2] = tracks.filter((t) => t.kind === 'audio')
  const s = secondsToTicks
  const place = (name: string, at: number, video: string | null, audio: string | null, inS = 0, outS: number | null = null) => {
    const item = byName(name)
    if (item) projectController.dispatch(placeMedia({ mediaId: item.id, sourceIn: s(inS), sourceOut: outS === null ? null : s(outS), at: s(at), videoTrackId: video, audioTrackId: audio, mode: 'overwrite' }))
  }
  place('testsrc_1080p24_h264', 0, v1!.id, a1!.id, 2, 6)
  place('testsrc_1080p24_prores', 4, v1!.id, a1!.id, 0, 6)
  place('still_4k', 2.5, v2!.id, null)
  place('song_120bpm', 0, null, a2!.id)
  const prores = projectController.project!.sequence.clips.filter((c) => c.name === 'testsrc_1080p24_prores').map((c) => c.id)
  projectController.dispatch(splitClips(prores, s(7)))
  projectController.dispatch(addMarker(s(4)))
  projectController.dispatch(addMarker(s(8)))
  timelineController.zoomToFit()
  timelineController.setPlayhead(s(3))
  const selected = projectController.project!.sequence.clips.filter((c) => c.name === 'testsrc_1080p24_h264').map((c) => c.id)
  timelineController.select(selected, 'replace')
  await wait(2500)
}

/** The speed/reverse/hold/dissolve timeline from speed-test.ts, played and checked frame by frame. */
async function runSpeedScenario(dialog: boolean): Promise<void> {
  if (!buildSpeedTimeline()) return
  const s = secondsToTicks
  timelineController.zoomToFit()
  workspaceController.focus('program-monitor')
  await wait(1500)
  if (dialog) {
    // The 200% clip, selected, with Speed/Duration open.
    const fast = projectController.project!.sequence.clips.find((c) => c.speed === 2 && !c.reverse)!
    timelineController.select([fast.id], 'replace')
    timelineController.setPlayhead(s(5))
    timelineController.openSpeedDialog()
    await wait(800)
    return
  }
  player.toggleStats()
  const report = await runSpeedTest(projectController.project!.sequence.settings.width)
  await window.ginosa.snapshot.report(report)
  timelineController.setPlayhead(s(9))
  await wait(1200)
}

/** Automated UI screenshots (npm run snapshot): set up a scene, then ask the main process to capture. */
async function runSnapshotScenario(scenario: string): Promise<void> {
  if (scenario !== 'start') {
    const path = await window.ginosa.snapshot.tempProjectPath()
    await projectController.createAt(path, 'Snapshot Project')
  }
  switch (scenario) {
    case 'analysis': {
      // M8 part 1: tempo detection on the 128 BPM drums, on a muted track, and the Audio Analysis window.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /beat_128bpm\.wav$/.test(f)), null)
      await wait(1500)
      try {
        await window.ginosa.snapshot.report(await analysisTest())
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message] })
      }
      workspaceController.open('audio-analysis')
      workspaceController.focus('audio-analysis')
      timelineController.zoomToFit()
      timelineController.setPlayhead(secondsToTicks(5))
      await wait(1500)
      break
    }
    case 'tabs':
    case 'tabshome': {
      // Decision 128: projects as tabs, and the clef as the Home button.
      try {
        await window.ginosa.snapshot.report(await tabsTest())
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message] })
      }
      if (scenario === 'tabshome') projectController.showHome()
      break
    }
    case 'automationtogether': {
      // W2.4: one automation clip moves the tempo and an effect; it plays and exports alike.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /square_1080\.png$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await automationTogetherTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'tempoauto': {
      // W2.3: a tempo ramp keeps the metronome, the cubes and Posterize Time on the beat.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /framecode_h264\.mp4$|square_1080\.png$/.test(f)), null)
      await wait(2000)
      await window.ginosa.snapshot.report(await tempoAutomationTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'automationeditor': {
      // W2.2: the automation editor; every shape plays as drawn.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /square_1080\.png$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await automationEditorTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'automation': {
      // W2.1 "done when": an automation clip moves values in playback and export alike.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /square_1080\.png$/.test(f)), null)
      await wait(1500)
      try {
        await window.ginosa.snapshot.report(await automationTest())
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message] })
      }
      timelineController.zoomToFit()
      timelineController.setPlayhead(secondsToTicks(4.4))
      await wait(1500)
      break
    }
    case 'modulation':
    case 'modulationui': {
      // M8 "done when": one source drives three values; export matches playback frame for frame.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /beat_128bpm\.wav$|square_1080\.png$/.test(f)), null)
      await wait(1500)
      try {
        const report = await modulationTest()
        if (scenario === 'modulation') await window.ginosa.snapshot.report(report)
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message] })
      }
      if (scenario === 'modulationui') {
        const sequence = projectController.project!.sequence
        timelineController.select([sequence.clips.find((c) => c.kind === 'video')!.id], 'replace')
        modulationUi.select(sequence.modulators[0]?.id ?? null)
        workspaceController.open('modulation')
        workspaceController.focus('effect-controls')
      }
      timelineController.zoomToFit()
      timelineController.setPlayhead(secondsToTicks(2.35))
      await wait(1500)
      break
    }
    case 'exportkeyframes':
    case 'exportrampsync':
    case 'keyframeswarning':
    case 'keyframesui':
    case 'keyframesgraph': {
      // M7: the keyframe test timeline; exported and checked, or shown in the editors.
      const wanted = scenario === 'exportrampsync' ? /sync_flash_beep\.mp4$/ : /square_1080\.png$|framecode_h264\.mp4$|patches_rec709\.mov$|tone_1khz\.wav$/
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => wanted.test(f)), null)
      await wait(1500)
      try {
        if (scenario === 'exportkeyframes') {
          await window.ginosa.snapshot.report(await exportKeyframesTest())
        } else if (scenario === 'exportrampsync') {
          await window.ginosa.snapshot.report(await exportRampSyncTest())
        } else {
          const built = buildKeyframeTimeline()
          const graph = scenario === 'keyframesgraph'
          timelineController.select(graph ? [built.square] : [built.patches, built.layer, built.tone, built.ramp], 'replace')
          timelineController.setPlayhead(secondsToTicks(graph ? 1.2 : 8.8))
          workspaceController.open('keyframe-editor')
          if (graph) {
            keyframeController.setMode('graph')
            keyframeController.focus({ clipId: built.square, effectId: null, param: 'position' })
            const k = projectController.project!.sequence.clips.find((c) => c.id === built.square)!.keyframes['position']!
            keyframeController.select(k.map((x) => ({ clipId: built.square, effectId: null, param: 'position', keyframeId: x.id })), 'replace')
          }
          workspaceController.focus('effect-controls')
          timelineController.zoomToFit()
          // Decision 42: the warning before keyframes are removed.
          if (scenario === 'keyframeswarning') void confirmKeyframeRemoval(3, 'Position')
          await wait(1800)
        }
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message] })
      }
      break
    }
    case 'exportsync':
    case 'exportcolour':
    case 'exportspeed':
    case 'exporteffects': {
      const pattern =
        scenario === 'exportsync'
          ? /sync_flash_beep\.mp4$/
          : scenario === 'exportcolour'
            ? /patches_(rec709|applelog)\.mov$/
            : scenario === 'exportspeed'
              ? /framecode_h264\.mp4$/
              : /patches_(rec709|applelog|applelog2)\.mov$|sync_flash_beep\.mp4$|framecode_h264\.mp4$/
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => pattern.test(f)), null)
      await wait(1500)
      try {
        const report =
          scenario === 'exportsync'
            ? await exportSyncTest()
            : scenario === 'exportcolour'
              ? await exportColourTest()
              : scenario === 'exportspeed'
                ? await exportSpeedTest(buildSpeedTimeline)
                : await exportEffectsTest()
        if (scenario === 'exporteffects') {
          workspaceController.open('effects-library')
          workspaceController.focus('effects-library')
          timelineController.zoomToFit()
          await wait(800)
        }
        await window.ginosa.snapshot.report(report)
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message] })
      }
      break
    }
    case 'footage':
    case 'footage2': {
      // Your Apple Log clips through ginosa: probe, detection, decoding, conversion, playback speed.
      const files = await window.ginosa.snapshot.referenceClips()
      await mediaController.importPaths(files, null)
      for (let i = 0; i < 40; i++) {
        await wait(500)
        if ((projectController.project?.media ?? []).every((m) => mediaController.get(m.id).status !== 'checking' && mediaController.get(m.id).thumbnailUrl)) break
      }
      const project = projectController.project!
      const v1 = project.sequence.tracks.find((t) => t.kind === 'video')!
      const a1 = project.sequence.tracks.find((t) => t.kind === 'audio')!
      const report: Record<string, unknown> = {}
      let at = 0
      for (const item of project.media) {
        const runtime = mediaController.get(item.id)
        const path = mediaController.playablePath(item)
        const opened = path ? await openMedia(path).catch((error: Error) => error.message) : 'no playable path'
        report[item.name] = {
          video: item.info.video,
          detected: effectiveColour(item),
          status: runtime.status,
          decodable: runtime.decodable,
          optimiseRequired: runtime.required,
          optimiseSuggested: runtime.suggested,
          decoderOpened: typeof opened === 'string' ? opened : opened.videoSink !== null,
          codec: typeof opened === 'string' ? null : await opened.video?.getCodecParameterString()
        }
        projectController.dispatch(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: secondsToTicks(4), at: secondsToTicks(at), videoTrackId: v1.id, audioTrackId: a1.id, mode: 'overwrite' }))
        at += 4
      }
      // Playback speed: 8 s across both clips, 4K HEVC 4:2:2 10-bit into a 1080p timeline.
      player.toggleStats()
      await player.play(1, 0)
      await wait(7500)
      report.playback = { stats: player.stats, debug: player.debug }
      player.stop()
      // Export speed on your footage: 8 s of 4K Apple Log → 1080p, H.264 and ProRes 422 HQ.
      for (const format of ['h264', 'prores-422hq'] as const) {
        const path = (await window.ginosa.snapshot.exportPath(`footage-${format}.${format === 'h264' ? 'mp4' : 'mov'}`))!
        await exporter.run(projectController.project!, { format, container: format === 'h264' ? 'mp4' : 'mov', bitrateMbps: 40, keyframeSeconds: 1 }, path)
        const done = exporter.state
        report[`export-${format}`] = done.kind === 'done' ? { fps: Math.round(done.fps * 10) / 10, seconds: Math.round(done.seconds * 10) / 10, size: done.result.size, tags: done.result.info?.video?.colour } : done
      }
      // A converted frame in the Source Monitor: Apple Log 1, or Apple Log 2 with --scenario footage2.
      const shown = projectController.project!.media[scenario === 'footage2' ? 1 : 0]
      timelineController.setPlayhead(secondsToTicks(6))
      if (shown) {
        workspaceController.open('source-monitor')
        mediaController.openInSource(shown.id, secondsToTicks(2))
      }
      await wait(2500)
      await window.ginosa.snapshot.report(report)
      break
    }
    case 'effectsgpu': {
      await window.ginosa.snapshot.report(await runEffectGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'followui': {
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      await buildFollowUi()
      await wait(1500)
      break
    }
    case 'exportmasks':
    case 'masksui': {
      // M9 masks: exported and checked against their keyframes, or shown being edited.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /square_1080\.png$|patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      if (scenario === 'exportmasks') {
        await window.ginosa.snapshot.report(await maskTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
        break
      }
      await buildMaskUiTimeline()
      await wait(1500)
      break
    }
    case 'feedback': {
      // M9 "done when": a Feedback effect exports, plays and scrubs exactly.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /square_1080\.png$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await feedbackTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      timelineController.zoomToFit()
      break
    }
    case 'cacheui': {
      // M9: the render bar, half rendered, over footage with a Feedback tunnel.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await renderCacheDemo().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      await wait(1000)
      break
    }
    case 'feedbackgpu': {
      await window.ginosa.snapshot.report(await runFeedbackGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'exportcolourlight': {
      // M10 end to end: Kick Flash on real drums, a grade and Mosaic, preview and export against the CPU maths.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$|beat_128bpm\.wav$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await colourLightExportTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('effect-controls')
      timelineController.zoomToFit()
      await wait(800)
      break
    }
    case 'gradientfidelity': {
      // M13's done-when: your Photoshop renders against ginosa's Gradient Map.
      await window.ginosa.snapshot.report(await runGradientFidelity().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'gradientui': {
      // M13: Gradient Map, Effect Controls and the Gradient Editor after importing a .grd.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await buildGradientUi().catch((error: Error) => ({ error: error.message, stack: error.stack })))
      await wait(2500)
      break
    }
    case 'colourlightui': {
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(2500)
      await buildColourLightUi()
      await wait(2500)
      break
    }
    case 'exportgrain': {
      // M11 end to end: Grain exported (ProRes 4444) and played, against the CPU maths frame by frame.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await grainExportTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('effect-controls')
      await wait(800)
      break
    }
    case 'grainui': {
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(2500)
      await buildGrainUi()
      await wait(2500)
      break
    }
    case 'rackui':
    case 'rackchannel': {
      // M12: Auto-fill from the test drums, Kick Flash on the Kick row, Posterize Time, in the Channel Rack.
      // rackchannel: then decisions 129 and 130 (the channel window, later cubes' amounts, whole sections).
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$|beat_128bpm\.wav$/.test(f)), null)
      await wait(2500)
      const built = await buildRackUi().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack }))
      if (scenario === 'rackui') await window.ginosa.snapshot.report(built)
      else await window.ginosa.snapshot.report(await channelWindowTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      await wait(2500)
      break
    }
    case 'heavy': {
      // Heavy conditions: many files at once, big stills, GPU loss, export memory, edits while playing.
      await window.ginosa.snapshot.report(await heavyTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'catchup4k': {
      // Catching up Datamosh on your 4K Apple Log clips, after Channel Rack edits (your recording of 11 Nov).
      await window.ginosa.snapshot.report(await catchUpPerf().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'detectbench': {
      // W4.1: Detect on songs whose hits are known (media/bench/keys and the test drums), scored channel by channel.
      await window.ginosa.snapshot.report(await detectBench().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'rackdetect': {
      // W3: Automatic Detection on the test drums on A1 (separated into stems when that's set up).
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /beat_128bpm\.wav$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await rackDetectTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'posterize': {
      // M12 "done when": Posterize Time's holds match the beat grid in every exported frame; a Channel Rack row drives Kick Flash.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /framecode_h264\.mp4$|patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await posterizeTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'graingpu': {
      // M11: Grain on the GPU against its CPU maths, pixel by pixel.
      await window.ginosa.snapshot.report(await runGrainGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'exportlook': {
      // Look LUTs end to end: imported into the project, preview and export from the first frame.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await lookLutExportTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('effect-controls')
      timelineController.select([projectController.project!.sequence.clips.find((c) => c.adjustment)?.id ?? ''], 'replace')
      timelineController.zoomToFit()
      await wait(1200)
      break
    }
    case 'multicam': {
      // W5.2–W5.3: a group from the media, the multi-camera view, recording with the keys, switching, a sync point.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /(multicam_song\.wav|take_(a|b|early)\.mp4)$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await multicamTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      await wait(1200)
      break
    }
    case 'multicamauto': {
      // W5.4–W5.5: favourites marked by dragging, B-roll, and Automatic cutting on the bar.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /(multicam_song\.wav|take_(a|b|early|noise)\.mp4)$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await multicamAutoTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      await wait(1200)
      break
    }
    case 'multicamsync': {
      // W5.1: takes synced to the song by their sound, through the timeline's Sync to Song by Sound.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /(multicam_song\.wav|take_[a-z]+\.mp4)$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await syncTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      timelineController.zoomToFit()
      await wait(1000)
      break
    }
    case 'datamoshbake': {
      // M15 "done when": Datamosh Bake bakes with FFglitch, plays on the timeline and re-bakes on change.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /(testsrc_1080p24_h264\.mp4|framecode_h264\.mp4|square_1080\.png)$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await datamoshBakeTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('effect-controls')
      workspaceController.focus('effect-controls')
      timelineController.zoomToFit()
      timelineController.setPlayhead(secondsToTicks(2.2))
      await wait(1500)
      break
    }
    case 'exportmosh': {
      // M14: Datamosh through the app: export twice, playback, jumps, and motion transfer.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /(testsrc_1080p24_h264\.mp4|square_1080\.png)$/.test(f)), null)
      await wait(2500)
      await window.ginosa.snapshot.report(await datamoshExportTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('effect-controls')
      timelineController.select([projectController.project!.sequence.clips.find((c) => c.adjustment)?.id ?? ''], 'replace')
      timelineController.zoomToFit()
      await wait(1200)
      break
    }
    case 'effectsperf': {
      // What a stack of effects costs: adding them (shaders), moving around, re-keying, the GPU, playback.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(2000)
      await window.ginosa.snapshot.report(await effectsPerf().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'controlpanel': {
      // The Control Panel and frames (wireframe phase 1), on the snapshot timeline, ending in the portrait frame.
      const all = await window.ginosa.snapshot.testMedia()
      await mediaController.importPaths(all.filter((f) => /(testsrc_1080p24_h264\.mp4|still_4k\.png|song_120bpm\.wav|testsrc_1080p24_prores\.mov)$/.test(f)), null)
      await wait(2500)
      await buildSnapshotTimeline()
      const folder = all[0]!.slice(0, all[0]!.lastIndexOf('/'))
      try {
        await window.ginosa.snapshot.report(await controlPanelTest(folder))
      } catch (error) {
        await window.ginosa.snapshot.report({ verdict: 'fail', reasons: [(error as Error).message], stack: (error as Error).stack })
      }
      // A narrow media column, to show its header still fits.
      workspaceController.setPanelSize('mediaWidth', 300)
      document.querySelectorAll<HTMLButtonElement>('.media-panel .segmented button')[0]?.click()
      timelineController.zoomToFit()
      break
    }
    case 'timelineperf':
    case 'timelineperf4k': {
      // The timeline's speed: zooming, scrolling and the playhead over a 4-minute edit (4k: of your Apple Log clips).
      const footage = scenario === 'timelineperf4k' ? await window.ginosa.snapshot.referenceClips() : []
      await mediaController.importPaths([...(await window.ginosa.snapshot.testMedia()).filter((f) => /(testsrc_1080p24_h264\.mp4|beat_128bpm\.wav)$/.test(f)), ...footage], null)
      await wait(2000)
      const names = footage.map((f) => (f.split('/').pop() ?? f).replace(/\.[^.]+$/, ''))
      await window.ginosa.snapshot.report(await timelinePerf(names).catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'waveformzoom':
    case 'waveformzoom2': {
      // Zoomable waveforms: the song's first kicks at the closest zoom (2400 px a second), or at 120.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /beat_128bpm\.wav$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await (scenario === 'waveformzoom' ? waveformAt(2400, 0.38) : waveformAt(120, 0)).catch((error: Error) => ({ verdict: 'fail', error: error.message })))
      break
    }
    case 'moshfootage': {
      // M14 side by side: your Apple Log clips moshed several ways, exported for scripts/codec-mosh.py.
      await window.ginosa.snapshot.report(await datamoshFootage().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      timelineController.zoomToFit()
      await wait(1000)
      break
    }
    case 'datamoshgpu': {
      // M14: Datamosh on the GPU, frame after frame, on pictures whose motion is known.
      await window.ginosa.snapshot.report(await runDatamoshGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'lookgpu': {
      // Look LUTs (decision 77) on the GPU against the CPU maths, with your LUTs too.
      await window.ginosa.snapshot.report(await runLookLutGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'gradientmapgpu': {
      // M13: Gradient Map on the GPU against its CPU maths.
      await window.ginosa.snapshot.report(await runGradientMapGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'exportgrading': {
      // M16 end to end: the three grading effects on an adjustment layer, preview and export against the CPU maths.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await gradingExportTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('effect-controls')
      timelineController.zoomToFit()
      await wait(1200)
      break
    }
    case 'gradingui': {
      // M16 through the app: the Colour Scopes on a known picture, the wheels, a hue curve, Pick Colour and Show Mask.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await gradingUiTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      await wait(1200)
      break
    }
    case 'mattingsetup': {
      // M17: npm run matting-setup's script, run by the app (as its Set Up would), its lines reported.
      const lines: string[] = []
      const off = window.ginosa.matting.onLine((line) => lines.push(line))
      const exitCode = await window.ginosa.matting.setUp().catch(() => -1)
      off()
      await window.ginosa.snapshot.report({ verdict: exitCode === 0 ? 'pass' : 'fail', exitCode, status: await window.ginosa.matting.status(), log: lines.filter((l) => !/^[#\s]*\d+(\.\d+)?%$/.test(l)).slice(-60) })
      break
    }
    case 'mattingbench': {
      // M17's speed test: MatAnyone 2 on this Mac's GPU (npm run matting-setup first), on 1080p test footage.
      const lines: string[] = []
      const off = window.ginosa.matting.onLine((line) => lines.push(line))
      const report = await (async () => {
        const status = await window.ginosa.matting.status()
        if (!status.ready) return { verdict: 'fail', reasons: [status.detail ?? 'not set up'] }
        const video = (await window.ginosa.snapshot.testMedia()).find((f) => /testsrc_1080p24_h264\.mp4$/.test(f))
        if (!video) return { verdict: 'fail', reasons: ['testsrc_1080p24_h264.mp4 is missing (npm run test-media)'] }
        const bench = await window.ginosa.matting.bench(video, 20, [360, 540, 720, 1080])
        return { verdict: 'pass', bench, log: lines.filter((l) => !/^\d+%|it\/s/.test(l)).slice(-30) }
      })().catch((error: Error) => ({ verdict: 'fail', error: error.message, log: lines.slice(-40) }))
      off()
      await window.ginosa.snapshot.report(report)
      break
    }
    case 'gradinggpu': {
      // M16: Colour Wheels, Hue Curves and HSL Secondary on the GPU against their CPU maths.
      await window.ginosa.snapshot.report(await runGradingGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'colourlightgpu': {
      // M10: Basic Correction, Curves, Levels and Mosaic on the GPU against their CPU maths.
      await window.ginosa.snapshot.report(await runColourLightGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'masksgpu': {
      await window.ginosa.snapshot.report(await runMaskGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'aimatte': {
      // M17 "done when": an AI Matte made through the app, against the test clip's true matte.
      await window.ginosa.snapshot.report(await aiMatteTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      workspaceController.open('masks')
      workspaceController.focus('masks')
      timelineController.zoomToFit()
      await wait(1500)
      break
    }
    case 'perfslider': {
      // M18: the performance slider's six steps on Datamosh over your 4K Apple Log clips.
      await window.ginosa.snapshot.report(await perfSliderTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      if (!document.querySelector('.perf-pop')) document.querySelector<HTMLButtonElement>('.perf-button')?.click()
      await wait(800)
      break
    }
    case 'perfsliderui': {
      // M18: the performance slider open at Performance Mode, over a moshed test clip (for the screenshot).
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(1500)
      const media = projectController.project!.media.find((m) => m.name === 'testsrc_1080p24_h264')!
      const v1 = projectController.project!.sequence.tracks.find((t) => t.kind === 'video')!.id
      projectController.dispatch(placeMedia({ mediaId: media.id, sourceIn: 0, sourceOut: secondsToTicks(4), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
      const clip = projectController.project!.sequence.clips.find((c) => c.kind === 'video')!
      projectController.dispatch(applyBuiltinPreset([clip.id], 'builtin:mosh-freeze-drift', 0))
      // 13 effect sources: the 11 colours, then the first two again with I.
      for (let i = 0; i < 12; i++) projectController.dispatch(addEffect([clip.id], 'invert'))
      player.setLevel(6)
      timelineController.setPlayhead(secondsToTicks(1.5))
      await wait(800)
      document.querySelector<HTMLButtonElement>('.perf-button')?.click()
      await wait(600)
      const squares = player.squares.map((q) => `${q.colour}${q.numeral ? ` ${q.numeral}` : ''}`)
      const right = squares.length === 13 && squares[11] === '#F2A7B8 I' && squares[12] === '#F3B1A2 I' && squares[10] === '#E0C1E5'
      await window.ginosa.snapshot.report({ verdict: document.querySelector('.perf-pop') && right ? 'pass' : 'fail', level: player.level, squares })
      break
    }
    case 'perfsliderexport': {
      // M18: export is the same at every step of the performance slider.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await perfSliderExportTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'aimatteui': {
      // M17 through the interface: New AI Matte, the rough shape, Show Outline, Make Matte.
      await window.ginosa.snapshot.report(await aiMatteUiTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      timelineController.zoomToFit()
      await wait(1500)
      break
    }
    case 'aimattereal': {
      // M17 on real footage: an AI Matte on a football player against a background remover's result.
      await window.ginosa.snapshot.report(await aiMatteRealTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      timelineController.zoomToFit()
      await wait(1500)
      break
    }
    case 'effectsmenu':
    case 'effectsmenuedit':
    case 'effectsmenupresets': {
      // M19: the effects menu used by hand (drags onto channels, make your own, presets, stars), left three ways for the pictures.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /patches_rec709\.mov$/.test(f)), null)
      await wait(1500)
      const finish = scenario === 'effectsmenu' ? 'beat' : scenario === 'effectsmenuedit' ? 'editor' : 'presets'
      await window.ginosa.snapshot.report(await effectsMenuTest(finish).catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      timelineController.zoomToFit()
      await wait(600)
      break
    }
    case 'vfxsheet':
    case 'vfxsheet2':
    case 'vfxsheet3': {
      // M19 part 2: the new effects and their presets on a moment of your own footage (read only), side by side.
      await mediaController.importPaths((await window.ginosa.snapshot.referenceClips()).slice(0, 1), null)
      for (let i = 0; i < 40 && !projectController.project?.media.every((m) => mediaController.get(m.id).status !== 'checking'); i++) await wait(500)
      await window.ginosa.snapshot.report(await vfxSheet(scenario === 'vfxsheet' ? 0 : scenario === 'vfxsheet2' ? 1 : 2).catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      await wait(500)
      break
    }
    case 'vfxgpu': {
      // M19 part 2: the new effects on the GPU against their CPU references, and their time at 4K.
      await window.ginosa.snapshot.report(await runVfxGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'beateffects': {
      // M19: each beat effect exported on a kick, against the same shot without it.
      await mediaController.importPaths((await window.ginosa.snapshot.testMedia()).filter((f) => /testsrc_1080p24_h264\.mp4$/.test(f)), null)
      await wait(1500)
      await window.ginosa.snapshot.report(await beatEffectsTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'mattegpu': {
      // M17: AI mattes into the frame's matte picture and read by masks, on the GPU against the CPU.
      await window.ginosa.snapshot.report(await runMatteGpuTest().catch((error: Error) => ({ verdict: 'fail', error: error.message, stack: error.stack })))
      break
    }
    case 'sourceplay': {
      // The Source Monitor on the new player: Apple Log converted, then picture/sound sync.
      const files = (await window.ginosa.snapshot.testMedia()).filter((f) => /patches_applelog\.mov$|sync_flash_beep\.mp4$/.test(f))
      await mediaController.importPaths(files, null)
      await wait(1500)
      const media = projectController.project!.media
      const log = media.find((m) => m.name === 'patches_applelog')!
      const sync = media.find((m) => m.name === 'sync_flash_beep')!
      workspaceController.open('source-monitor')
      mediaController.openInSource(log.id)
      await wait(1500)
      const patches: Array<[number, number, number]> = [[0.2, 0.2, 0.2], [0.502, 0.502, 0.502], [0.6, 0.251, 0.149], [0.149, 0.451, 0.702], [0.949, 0.949, 0.949]]
      const expected = patches.map((p) => appleLogToRec709(p, 'bt2020').map((v) => Math.round(v * 1000) / 1000))
      const got = sourcePlayer.lastStill ? await readPixels(sourcePlayer.lastStill, [128, 384, 640, 896, 1152].map((x) => [x, 360] as [number, number])) : []
      const colourError = got.length ? Math.max(...got.flatMap((g, i) => g.map((v, c) => Math.abs(v - expected[i]![c]!)))) : null
      mediaController.openInSource(sync.id)
      await wait(1500)
      const report = await runSyncTest(6, secondsToTicks(1), sourcePlayer)
      await window.ginosa.snapshot.report({ colour: { worstError: colourError, expected, got }, sync: report })
      mediaController.openInSource(sync.id, secondsToTicks(3))
      await wait(1000)
      break
    }
    case 'logview': {
      // Each patch clip through the real playback path: decoder request, detection, shader.
      const files = (await window.ginosa.snapshot.testMedia()).filter((f) => /patches_(applelog|applelog2|rec709|hlg|pq)\.mov$/.test(f))
      await mediaController.importPaths(files, null)
      await wait(1500)
      const patches: Array<[number, number, number]> = [[0.2, 0.2, 0.2], [0.502, 0.502, 0.502], [0.6, 0.251, 0.149], [0.149, 0.451, 0.702], [0.949, 0.949, 0.949]]
      const report: Record<string, unknown> = {}
      const v1 = projectController.project!.sequence.tracks.find((t) => t.kind === 'video')!
      for (const item of projectController.project!.media) {
        projectController.dispatch(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: null, at: 0, videoTrackId: v1.id, audioTrackId: null, mode: 'overwrite' }))
        timelineController.setPlayhead(secondsToTicks(0.5))
        await wait(1200)
        const got = player.lastStill ? await readPixels(player.lastStill, [192, 576, 960, 1344, 1728].map((x) => [x, 540] as [number, number])) : []
        const colour = effectiveColour(item)
        const convert = (p: [number, number, number]) =>
          colour === 'apple-log' ? appleLogToRec709(p, 'bt2020') : colour === 'apple-log-2' ? appleLogToRec709(p, 'apple-wide-gamut') : colour === 'hlg' || colour === 'pq' ? hdrToSdr(p, colour) : p
        const expected = patches.map((p) => convert(p).map((v) => Math.round(v * 1000) / 1000))
        const worst = Math.max(...got.flatMap((g, i) => g.map((v, c) => Math.abs(v - expected[i]![c]!))))
        report[item.name] = { detected: colour, worstError: Math.round(worst * 1000) / 1000, expected, got }
      }
      await window.ginosa.snapshot.report(report)
      break
    }
    case 'colour': {
      const files = (await window.ginosa.snapshot.testMedia()).filter((f) => f.includes('patches_'))
      const report: Record<string, unknown> = { expected: [[0.2, 0.2, 0.2], [0.502, 0.502, 0.502], [0.6, 0.251, 0.149], [0.149, 0.451, 0.702], [0.949, 0.949, 0.949]] }
      for (const file of files) {
        const name = file.split('/').pop()!
        try {
          report[name] = {
            asTagged: await probePatches(file, null),
            asSrgb: await probePatches(file, { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: (file.includes('rec709') ? 'bt709' : 'bt2020-ncl') as VideoMatrixCoefficients, fullRange: false })
          }
        } catch (error) {
          report[name] = (error as Error).message
        }
      }
      await window.ginosa.snapshot.report(report)
      break
    }
    case 'windows':
      workspaceController.open('project-settings')
      workspaceController.open('diagnostics')
      workspaceController.open('playback-test')
      workspaceController.minimize('playback-test')
      break
    case 'settings': {
      workspaceController.open('project-settings')
      projectController.dispatch(setSequenceSettings({ width: 1080, height: 1920 }))
      projectController.dispatch(addTrack('video'))
      const first = projectController.project?.sequence.tracks[0]
      if (first) projectController.dispatch(renameTrack(first.id, 'Performance'))
      break
    }
    case 'docked':
      workspaceController.setDocked('project-settings', true)
      workspaceController.setDocked('diagnostics', true)
      break
    case 'media':
    case 'source':
    case 'cache':
    case 'waveform':
    case 'icons':
    case 'timeline':
    case 'drag':
    case 'composite':
    case 'playback':
    case 'exportui':
    case 'effectsui':
    case 'sync':
    case 'speed':
    case 'speeddialog': {
      const all = await window.ginosa.snapshot.testMedia()
      const special = (f: string) => /sync_flash_beep\.mp4$|framecode_h264\.mp4$|patches_[a-z0-9]+\.mov$|square_1080\.png$|tone_1khz\.wav$|beat_128bpm\.wav$/.test(f)
      const files =
        scenario === 'sync' ? all.filter((f) => f.endsWith('sync_flash_beep.mp4')) : scenario === 'speed' || scenario === 'speeddialog' ? all.filter((f) => f.endsWith('framecode_h264.mp4')) : all.filter((f) => !special(f))
      await mediaController.importPaths(files, null)
      const bin = createBin('Selects', null)
      projectController.dispatch(bin)
      const media = projectController.project?.media ?? []
      const h264 = media.find((m) => m.name === 'testsrc_1080p24_h264')
      const hevc = media.find((m) => m.name === 'testsrc_1080p24_hevc')
      if (hevc) projectController.dispatch(moveToBin([hevc.id], [], bin.binId))
      // Let checks, thumbnails and the ProRes optimised copy finish.
      for (let i = 0; i < 60; i++) {
        await wait(500)
        const busy = (projectController.project?.media ?? []).some((m) => {
          const r = mediaController.get(m.id)
          return r.status === 'checking' || r.job?.status === 'running' || r.job?.status === 'queued' || (m.kind !== 'audio' && !r.thumbnailUrl && r.status === 'online')
        })
        if (!busy) break
      }
      if (scenario === 'source' && h264) {
        projectController.dispatch(setMarks(h264.id, { in: secondsToTicks(2), out: secondsToTicks(6) }))
        mediaController.openInSource(h264.id)
        workspaceController.open('source-monitor')
      }
      if (scenario === 'cache') workspaceController.open('cache-manager')
      if (scenario === 'timeline' || scenario === 'drag' || scenario === 'composite' || scenario === 'playback' || scenario === 'exportui' || scenario === 'effectsui') await buildSnapshotTimeline()
      if (scenario === 'effectsui') {
        // An adjustment layer over V1 with Invert (luminance) and Transform; Invert on a clip too.
        const seq = projectController.project!.sequence
        const v1clip = seq.clips.find((c) => c.name === 'testsrc_1080p24_h264' && c.kind === 'video')!
        projectController.dispatch(addEffect([v1clip.id], 'invert'))
        timelineController.setPlayhead(secondsToTicks(5))
        timelineController.newAdjustmentLayer()
        const layer = projectController.project!.sequence.clips.find((c) => c.adjustment)!
        projectController.dispatch(addEffect([layer.id], 'invert'))
        projectController.dispatch(addEffect([layer.id], 'transform'))
        const [inv, tr] = projectController.project!.sequence.clips.find((c) => c.adjustment)!.effects
        projectController.dispatch(setEffectValues(layer.id, inv!.id, { params: { channel: 'luminance', amount: 80 } }))
        projectController.dispatch(setEffectValues(layer.id, tr!.id, { params: { scale: 70, rotation: 8, edges: 'mirror' } }))
        timelineController.select([layer.id], 'replace')
        workspaceController.open('effects-library')
        workspaceController.focus('effect-controls')
        await wait(1500)
      }
      if (scenario === 'exportui') {
        // The Export window after a real export of the snapshot timeline.
        workspaceController.open('export')
        await wait(500)
        const path = (await window.ginosa.snapshot.exportPath('ui.mp4'))!
        await exporter.run(projectController.project!, { format: 'h264', container: 'mp4', bitrateMbps: 40, keyframeSeconds: 1 }, path)
        await window.ginosa.snapshot.report(exporter.state)
        await wait(800)
      }
      if (scenario === 'composite') {
        // Motion, opacity and a blend mode on the still over V1.
        const still = projectController.project!.sequence.clips.find((c) => c.name === 'still_4k')!
        projectController.dispatch(setClipProperties([still.id], { motion: { scale: 22, scaleWidth: 160, rotation: 12, positionX: 1350, positionY: 380 }, opacity: 85, blendMode: 'difference' }))
        const linkedSound = projectController.project!.sequence.clips.find((c) => c.kind === 'audio' && c.name === 'song_120bpm')!
        projectController.dispatch(setClipProperties([linkedSound.id], { volume: -4.5 }))
        timelineController.select([still.id, linkedSound.id], 'replace')
        workspaceController.focus('effect-controls')
        await wait(1500)
      }
      if (scenario === 'playback') {
        player.toggleStats()
        await player.play(1, 0)
        await wait(4000)
        await window.ginosa.snapshot.report({ stats: player.stats, playing: player.playing, debug: player.debug })
      }
      if (scenario === 'sync') {
        const sync = projectController.project!.media[0]
        if (sync) {
          const tracks = projectController.project!.sequence.tracks
          projectController.dispatch(placeMedia({ mediaId: sync.id, sourceIn: 0, sourceOut: null, at: 0, videoTrackId: tracks.find((t) => t.kind === 'video')!.id, audioTrackId: tracks.find((t) => t.kind === 'audio')!.id, mode: 'overwrite' }))
          await wait(1000)
          player.toggleStats()
          const report = await runSyncTest(6, secondsToTicks(1))
          await window.ginosa.snapshot.report(report)
          await player.play(1, secondsToTicks(2))
          await wait(1500)
        }
      }
      if (scenario === 'speed' || scenario === 'speeddialog') await runSpeedScenario(scenario === 'speeddialog')
      if (scenario === 'drag') {
        // Grab the still on V2 and hold it 1.3 s later: the preview and the snap guide should show.
        const sequence = projectController.project!.sequence
        const still = sequence.clips.find((c) => c.name === 'still_4k')!
        const row = layoutRows(sequence).rows.find((r) => r.track.id === still.trackId)!
        const x = timeToX(still.start + still.duration / 2, timelineController.view)
        const y = RULER_HEIGHT + row.top + row.height / 2 - timelineController.scrollY
        const drag = new TimelineInteraction()
        timelineController.deselect()
        drag.down(new PointerEvent('pointerdown', { button: 0 }), x, y)
        const dx = timelineController.view.pps * 1.3
        drag.move(new PointerEvent('pointermove', { buttons: 1 }), x + dx / 2, y)
        drag.move(new PointerEvent('pointermove', { buttons: 1 }), x + dx, y)
        await wait(800)
      }
      if (scenario === 'icons') {
        // Every icon state at once: hidden, locked and muted tracks, window and dock buttons.
        const tracks = projectController.project?.sequence.tracks ?? []
        const [v1, v2] = tracks.filter((t) => t.kind === 'video')
        const [a1] = tracks.filter((t) => t.kind === 'audio')
        if (v2) projectController.dispatch(setTrackFlag(v2.id, 'visible', false))
        if (v1) projectController.dispatch(setTrackFlag(v1.id, 'locked', true))
        if (a1) projectController.dispatch(setTrackFlag(a1.id, 'muted', true))
        workspaceController.setDocked('project-settings', true)
        if (h264) mediaController.openInSource(h264.id)
        workspaceController.open('source-monitor')
      }
      const song = (projectController.project?.media ?? []).find((m) => m.kind === 'audio')
      if (scenario === 'waveform' && song) {
        projectController.dispatch(setMarks(song.id, { in: secondsToTicks(4), out: secondsToTicks(12) }))
        mediaController.openInSource(song.id)
        workspaceController.open('source-monitor')
        await wait(1500)
      }
      break
    }
    case 'recovery':
    case 'recovered': {
      // Edit, "crash", reopen: the recovery dialog must offer exactly these changes back.
      projectController.dispatch(setSequenceSettings({ width: 1080, height: 1920 }))
      projectController.dispatch(addTrack('audio'))
      const first = projectController.project?.sequence.tracks[0]
      if (first) projectController.dispatch(renameTrack(first.id, 'Recovered'))
      const path = projectController.path
      await wait(300)
      await window.ginosa.snapshot.simulateCrash()
      projectController.forgetAfterSimulatedCrash()
      if (path) await projectController.open(path)
      if (scenario === 'recovered') {
        await projectController.resolveRecovery(true)
        workspaceController.open('project-settings')
      }
      break
    }
  }
  await wait(1500)
  await window.ginosa.snapshot.ready()
}

void analysisController

export function App() {
  useObservable(projectController)
  useObservable(workspaceController)
  const [prompt, setPrompt] = useState<PromptRequest | null>(null)
  const hasProject = projectController.project !== null

  // Start-up: layouts, recent projects, and reopening a project that was interrupted by a crash.
  useEffect(() => {
    const scenario = window.ginosa.snapshot.scenario
    void (async () => {
      await workspaceController.load()
      await projectController.refreshRecent()
      if (scenario) {
        await runSnapshotScenario(scenario)
        return
      }
      // Every project a crash interrupted comes back in its own tab.
      for (const item of projectController.recent.filter((entry) => entry.interrupted)) await projectController.open(item.path)
    })()
  }, [])

  // Keep the native menu in step with the app.
  useEffect(() => {
    let frame = 0
    const push = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => window.ginosa.menu.setState(menuState()))
    }
    push()
    const offProject = projectController.subscribe(push)
    const offWorkspace = workspaceController.subscribe(push)
    return () => {
      offProject()
      offWorkspace()
      cancelAnimationFrame(frame)
    }
  }, [])

  // Premiere's timeline shortcuts. Panels that handle a key themselves (Media, Source
  // Monitor) mark it handled first; text fields are left alone.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditingText() || !projectController.project || document.querySelector('.modal-backdrop')) return
      const active = document.activeElement
      const focus = active?.closest('.timeline-panel') ? 'timeline' : active?.closest('.source-monitor') ? 'source' : 'other'
      // Multi-camera (W5): 1–9, 0 and the comma are the angles, when there's a group.
      if (focus !== 'source' && multicamUi.handleKey(event)) {
        event.preventDefault()
        return
      }
      if (timelineController.handleKey(event, focus)) event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Control-Tab and Control-Shift-Tab: the next and previous project tab, as in Chrome (also on the home page).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !event.ctrlKey || event.metaKey || event.altKey || document.querySelector('.modal-backdrop')) return
      event.preventDefault()
      projectController.cycle(event.shiftKey ? -1 : 1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Menu commands.
  useEffect(() => {
    const askName = (title: string, label: string, initial: string, confirm: string) =>
      new Promise<string | null>((resolve) =>
        setPrompt({
          title,
          label,
          initial,
          confirm,
          resolve: (value) => {
            setPrompt(null)
            resolve(value)
          }
        })
      )

    return window.ginosa.menu.onCommand(async (command: MenuCommand) => {
      switch (command.type) {
        case 'new-project':
          return projectController.newProject()
        case 'import':
          return mediaController.chooseAndImport(mediaController.targetBinId)
        case 'export':
          return workspaceController.open('export')
        case 'new-adjustment-layer':
          return timelineController.newAdjustmentLayer()
        case 'new-bin':
          return mediaController.newBin()
        case 'open-project':
          return projectController.open()
        case 'open-recent':
          return projectController.open(command.path)
        case 'save':
          return void (await projectController.save())
        case 'save-as':
          return projectController.saveAs()
        case 'close-project':
          return projectController.close()
        case 'show-home':
          return projectController.showHome()
        case 'cycle-tab':
          return projectController.cycle(command.step)
        case 'reveal-project':
          return projectController.reveal()
        case 'undo':
          if (isEditingText()) document.execCommand('undo')
          else projectController.undo()
          return
        case 'redo':
          if (isEditingText()) document.execCommand('redo')
          else projectController.redo()
          return
        case 'toggle-window':
          return workspaceController.toggle(command.id)
        case 'workspace-apply':
          return workspaceController.apply(command.name)
        case 'workspace-reset':
          return workspaceController.reset()
        case 'render-previews':
          void renderCache.renderSection()
          return
        case 'delete-previews': {
          const project = projectController.project
          if (!project) return
          void warnings.confirm('Delete this project’s previews?', 'The rendered previews of this project are deleted. Frames with effects play live again until you render them (Enter).', 'Delete Previews').then(async (ok) => {
            if (!ok) return
            await window.ginosa.cache.clear(project.id, 'renders')
            renderCache.reload()
            projectController.showMessage('Previews deleted')
          })
          return
        }
        case 'clean-up-project': {
          const project = projectController.project
          if (!project) return
          const what = command.autosaves ? 'its cache and its autosave snapshots' : 'its cache'
          void warnings
            .confirm(
              `Clean up “${project.name}”?`,
              `For a finished project: ginosa saves it if needed, closes it, and deletes ${what}: thumbnails, waveforms, optimised copies, previews and analysis${command.autosaves ? ', plus the crash-recovery snapshots in the project folder' : ''}. Your project file, its LUTs and your media stay. Everything deleted is made again if you open it later (optimised copies take a while).`,
              'Clean Up'
            )
            .then(async (ok) => {
              if (!ok) return
              const done = await projectController.cleanUpFinished(command.autosaves)
              if (done) projectController.showMessage(`Cleaned up “${project.name}”${command.autosaves ? ` (${done.autosaves} autosave${done.autosaves === 1 ? '' : 's'} removed)` : ''}`)
            })
          return
        }
        case 'show-warnings': {
          const count = warnings.showAllAgain()
          projectController.showMessage(count > 0 ? `ginosa will ask again before the ${count} kind${count === 1 ? '' : 's'} of change you'd silenced` : 'No warnings were silenced')
          return
        }
        case 'workspace-save-as': {
          const name = await askName('Save Workspace', 'Workspace name', `${workspaceController.activeName} copy`, 'Save')
          if (name) workspaceController.saveAs(name)
          return
        }
      }
    })
  }, [])

  // Window close and Cmd+Q: ask about unsaved changes first.
  useEffect(
    () =>
      window.ginosa.app.onCloseRequested(async () => {
        if (await projectController.prepareToQuit()) window.ginosa.app.closeNow()
        else window.ginosa.app.closeCancelled()
      }),
    []
  )

  return (
    <div className="app">
      <TitleBar />
      {hasProject ? (
        <>
          <ControlPanel />
          <Workspace />
        </>
      ) : (
        <StartScreen />
      )}
      <RecoveryDialog />
      <PromptDialog request={prompt} />
      <WarningDialog />
      <ErrorToast />
    </div>
  )
}
