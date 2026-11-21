import type { ReactNode } from 'react'
import { AutomationEditorWindow } from '../automation/AutomationEditorWindow'
import { AudioAnalysisWindow } from '../windows/AudioAnalysisWindow'
import { CacheManagerWindow } from '../windows/CacheManagerWindow'
import { ChannelRackWindow } from '../windows/ChannelRackWindow'
import { DiagnosticsWindow } from '../windows/DiagnosticsWindow'
import { EffectControlsWindow } from '../windows/EffectControlsWindow'
import { ExportWindow } from '../windows/ExportWindow'
import { GradientEditorWindow } from '../windows/GradientEditorWindow'
import { EffectsLibraryWindow } from '../windows/EffectsLibraryWindow'
import { HistoryWindow } from '../windows/HistoryWindow'
import { KeyframeEditorWindow } from '../windows/KeyframeEditorWindow'
import { ModulationWindow } from '../windows/ModulationWindow'
import { MasksWindow } from '../windows/MasksWindow'
import { PlaybackTestWindow } from '../windows/PlaybackTestWindow'
import { ProjectSettingsWindow } from '../windows/ProjectSettingsWindow'
import { SourceMonitorWindow } from '../windows/SourceMonitorWindow'
import { MulticamWindow } from '../multicam/MulticamWindow'
import { ColourScopesWindow } from '../scopes/ColourScopesWindow'

/** Window contents by id. New windows (Effects Library, Keyframe Editor…) register in specs.ts and here. */
export function renderWindow(id: string): ReactNode {
  switch (id) {
    case 'project-settings':
      return <ProjectSettingsWindow />
    case 'history':
      return <HistoryWindow />
    case 'diagnostics':
      return <DiagnosticsWindow />
    case 'effect-controls':
      return <EffectControlsWindow />
    case 'source-monitor':
      return <SourceMonitorWindow />
    case 'export':
      return <ExportWindow />
    case 'effects-library':
      return <EffectsLibraryWindow />
    case 'keyframe-editor':
      return <KeyframeEditorWindow />
    case 'audio-analysis':
      return <AudioAnalysisWindow />
    case 'modulation':
      return <ModulationWindow />
    case 'masks':
      return <MasksWindow />
    case 'cache-manager':
      return <CacheManagerWindow />
    case 'channel-rack':
      return <ChannelRackWindow />
    case 'gradient-editor':
      return <GradientEditorWindow />
    case 'playback-test':
      return <PlaybackTestWindow />
    case 'automation-editor':
      return <AutomationEditorWindow />
    case 'multicam':
      return <MulticamWindow />
    case 'colour-scopes':
      return <ColourScopesWindow />
    default:
      return null
  }
}
