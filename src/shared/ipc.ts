/**
 * Types shared by the main process, the preload bridge and the renderer.
 * Keep this file free of Node or DOM imports so every side can use it.
 */

import type { MediaFingerprint, MediaInfo } from '../engine/project/media'
import type { ExportSettings } from '../engine/export/export-settings'
import type { FrameRate } from '../engine/time'
import type { VectorFrame } from '../engine/datamosh/vectors'
import type {
  CacheCategory,
  CacheProjectUsage,
  FileStatus,
  FolderListing,
  GenerateRequest,
  OptimiseJob,
  OptimiseRequest,
  ProbeResult
} from './media-types'
import type { SymbolSet } from './symbols'

export interface ExportBegin {
  settings: ExportSettings
  width: number
  height: number
  rate: FrameRate
  /** Sample frames of the mixed-down sound that will follow. */
  audioFrames: number
  sampleRate: number
  output: string
}

export interface ExportAnalysis {
  width: number
  height: number
  fps: number
  videoStart: number
  audioStart: number
  rows: number[][][]
  onsets: number[]
  /** Sound level: RMS of the mono mix in 10 ms windows from the audio stream's start. */
  envelope: number[]
  tags: { primaries: string | null; transfer: string | null; matrix: string | null; range: string | null }
}

/** AI matting (M17): whether MatAnyone 2 is set up (main/matting/matting-service.ts). */
export interface MattingStatus {
  ready: boolean
  detail: string | null
}

/** The M17 speed test's results (scripts/matting/bench.py). */
export interface MattingBench {
  video: string
  size: [number, number]
  frames: number
  device: string
  torch: string
  loadSeconds: number
  runs: Array<{ workingSize: [number, number]; fps: number; msPerFrame: number; slowestMs: number; alphaMean: number; gpuMemoryMB?: number }>
}

/** AI Matte (M17): a matte to make from frames the interface sends (see main/matting/matting-service.ts). */
export interface MatteBegin {
  projectId: string
  /** The matte's key (matteKey): its file is mattes/<key>.mp4 in the project's cache. */
  key: string
  /** The working size (matteSize): the frames sent and the matte written. */
  width: number
  height: number
  rate: FrameRate
  frames: number
  /** The frame (from the clip's start) the outline is drawn on. */
  keyFrame: number
  /** The rough shape on that frame, one byte a pixel (255 inside). */
  rough: Uint8Array
}

export interface MatteFile {
  key: string
  path: string
  frames: number
  size: number
  info: MediaInfo
  /** How sure SAM 2.1 was of its outline, and how much of the rough shape it fills. */
  outline?: { score: number; insideRough: number }
  seconds?: number
}

export interface MatteProgress {
  id: string
  stage: 'loading' | 'outline' | 'matting' | 'encoding'
  /** Frames matted so far, out of `frames` (stage matting). */
  done: number
  frames: number
}

/** SAM 2.1's outline of the person in the rough shape, on one frame (raw, one byte a pixel, 0 or 255). */
export interface MatteOutline {
  ok: boolean
  error?: string
  score?: number
  insideRough?: number
  seconds?: number
  mask?: Uint8Array
  /** Which of the candidates is the outline. */
  chosen?: number
  /** Every outline SAM 2.1 offered (its three guesses, and its single answer for a box). */
  candidates?: Array<{ kind: string; score: number; inside: number; spill: number; covers: number; mask?: Uint8Array }>
}

/** Datamosh Bake (M15): a bake to make from frames the interface sends (see main/export/bake-service.ts). */
export interface BakeBegin {
  projectId: string
  /** The bake's key (bakeKey): its file is bakes/<key>.mp4 in the project's cache. */
  key: string
  /** The size it's encoded at (bakeSize), and the size it's written at (the effect's picture). */
  width: number
  height: number
  output: { width: number; height: number }
  rate: FrameRate
  frames: number
  /** The plan (planBake): where the encoder makes keyframes, and the order the frames go back in. */
  keyframes: number[]
  order: number[]
  quantiser: number
  /** Each frame's vector values, or null when nothing moves them (then ffedit isn't run). */
  vectors: VectorFrame[] | null
  /** Half pixels of the bake per pixel of a 1080-high picture. */
  unit: number
  seed: number
  /** A motion source's frames follow too ('motion'), and its vectors replace the picture's. */
  motion: boolean
}

export interface BakeFile {
  key: string
  path: string
  frames: number
  size: number
  info: MediaInfo
  /** What ffedit said, and what the motion source's vectors were like (for tests and the log). */
  notes?: string[]
}

export interface BakeProgress {
  id: string
  stage: 'breaking' | 'vectors' | 'decoding'
  fraction: number
}

export interface BakeStatus {
  ready: boolean
  version: string | null
  detail: string | null
}

export interface ExportResult {
  path: string
  size: number
  frames: number
  /** The finished file as ffprobe reads it (codec, colour tags, duration). */
  info: MediaInfo | null
}

/** Custom URL scheme that streams local media files (read-only, with HTTP range support). */
export const MEDIA_SCHEME = 'ginosa-media'

/** Build a URL the renderer can fetch for a local file path. */
export function mediaUrlForPath(absolutePath: string): string {
  return `${MEDIA_SCHEME}://local/${encodeURIComponent(absolutePath)}`
}

/** Inverse of mediaUrlForPath. Returns null when the URL is not a media URL. */
export function pathFromMediaUrl(url: string): string | null {
  const prefix = `${MEDIA_SCHEME}://local/`
  if (!url.startsWith(prefix)) return null
  const encoded = url.slice(prefix.length).split(/[?#]/)[0] ?? ''
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

export type TestEffect = 'none' | 'invert'

/** A render-harness job, built by the main process from command-line flags. */
export interface HarnessJob {
  input: string
  inputUrl: string
  /** Frame indices to render (0-based, in the file's own frame rate). */
  frames: number[]
  effect: TestEffect
  amount: number
  outDir: string
}

export interface HarnessFrameResult {
  frame: number
  file: string
  timestamp: number | null
  decodeMs: number
  gpuMs: number
}

export interface HarnessReport {
  ok: boolean
  error?: string
  job: HarnessJob
  diagnostics: unknown
  clip: unknown
  frames: HarnessFrameResult[]
}

/** A project as stored on disk: a folder named `<Name>.ginosa` holding project.json. */
export const PROJECT_EXTENSION = '.ginosa'

export interface RecentProject {
  name: string
  path: string
  openedAt: string
  /** When the project was made (from its project file), for the title screen's Date Created. */
  createdAt?: string
  /** The last session with this project ended without closing it (crash or force quit). */
  interrupted?: boolean
}

export interface RecoveryInfo {
  /** JSON of the newest snapshot (project.json or an autosave), before the journal is replayed. */
  baseJson: string
  /** When that snapshot was written. */
  baseSavedAt: string
  /** Each entry is one change's Immer patches, in order. */
  journal: unknown[][]
  /** Time of the last journal entry, i.e. the last change before the crash. */
  lastChangeAt: string | null
}

export interface OpenedProject {
  path: string
  json: string
  recovery: RecoveryInfo | null
  /** It's already open in a tab (nothing was read): switch to it. */
  alreadyOpen?: boolean
}

export interface JournalEntry {
  seq: number
  at: string
  kind: 'do' | 'undo' | 'redo'
  label: string
  patches: unknown[]
}

/** Commands sent from the native menu to the renderer. */
export type MenuCommand =
  | { type: 'new-project' }
  | { type: 'import' }
  | { type: 'export' }
  | { type: 'new-adjustment-layer' }
  | { type: 'new-bin' }
  | { type: 'open-project' }
  | { type: 'open-recent'; path: string }
  | { type: 'save' }
  | { type: 'save-as' }
  | { type: 'close-project' }
  | { type: 'reveal-project' }
  | { type: 'show-home' }
  | { type: 'cycle-tab'; step: 1 | -1 }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'toggle-window'; id: string }
  | { type: 'workspace-apply'; name: string }
  | { type: 'workspace-save-as' }
  | { type: 'workspace-reset' }
  | { type: 'show-warnings' }
  | { type: 'render-previews' }
  | { type: 'delete-previews' }
  | { type: 'clean-up-project'; autosaves: boolean }

/** What the renderer tells the main process so the native menu can reflect it. */
export interface MenuState {
  hasProject: boolean
  /** Open projects (tabs, decision 128). */
  tabCount: number
  dirty: boolean
  undoLabel: string | null
  redoLabel: string | null
  windows: Array<{ id: string; title: string; shortcut: string; open: boolean }>
  workspaces: string[]
  activeWorkspace: string | null
  recent: RecentProject[]
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel'

/** API exposed to the renderer by the preload script as `window.ginosa`. */
export interface GinosaBridge {
  versions: { electron: string; chrome: string; node: string }
  platform: string
  arch: string
  openMediaDialog(): Promise<string | null>
  mediaUrl(absolutePath: string): string
  harness: {
    getJob(): Promise<HarnessJob | null>
    writeFile(name: string, data: ArrayBuffer): Promise<string>
    done(report: HarnessReport): Promise<void>
    log(message: string): void
  }
  project: {
    /** Asks where to create a new project. Returns the folder path (not yet created) or null. */
    chooseNewLocation(): Promise<string | null>
    create(path: string, json: string): Promise<void>
    /** Shows the open dialog when no path is given. */
    open(path?: string): Promise<OpenedProject | null>
    /** The rest act on the open project (tab) at `path`. */
    save(path: string, json: string): Promise<void>
    saveAs(path: string, json: string): Promise<string | null>
    autosave(path: string, json: string): Promise<void>
    /** Deletes the project's autosave snapshots; returns how many. */
    deleteAutosaves(path: string): Promise<number>
    journal(path: string, entry: JournalEntry): void
    discardRecovery(path: string): Promise<void>
    close(path: string): Promise<void>
    recent(): Promise<RecentProject[]>
    reveal(path: string): Promise<void>
    askUnsaved(projectName: string): Promise<UnsavedChoice>
    showError(title: string, detail: string): Promise<void>
  }
  workspace: {
    load(): Promise<unknown>
    save(data: unknown): Promise<void>
  }
  menu: {
    setState(state: MenuState): void
    onCommand(listener: (command: MenuCommand) => void): () => void
  }
  app: {
    onCloseRequested(listener: () => void): () => void
    closeNow(): void
    closeCancelled(): void
  }
  media: {
    chooseImport(): Promise<string[]>
    classify(paths: string[]): Promise<{ files: string[]; folders: Array<{ name: string; files: string[] }> }>
    /** The folder browser: pick a folder, and list a folder's subfolders and media files (read only). */
    chooseFolder(): Promise<string | null>
    listFolder(folder: string): Promise<FolderListing>
    probe(paths: string[]): Promise<ProbeResult[]>
    probeOne(path: string): Promise<ProbeResult>
    thumbnail(request: GenerateRequest): Promise<string>
    waveform(request: GenerateRequest): Promise<ArrayBuffer>
    checkFiles(items: Array<{ id: string; path: string; fingerprint: MediaFingerprint }>): Promise<Array<{ id: string; status: FileStatus }>>
    chooseRelink(fileName: string): Promise<string | null>
    /** Input LUTs (.cube): pick one, copy it into the project folder, read it back. */
    /** Asks for a .cube: for a file's input conversion, or a Look LUT effect. */
    chooseLut(purpose?: 'input' | 'look'): Promise<string | null>
    /** The .cube files in the project's luts folder. */
    listLuts(projectPath: string): Promise<Array<{ name: string; file: string }>>
    importLut(projectPath: string, source: string): Promise<{ name: string; file: string }>
    readLut(projectPath: string, file: string): Promise<string>
    searchMoved(folder: string, wanted: Array<{ id: string; fileName: string; size: number }>): Promise<Array<{ id: string; path: string }>>
    reveal(path: string): Promise<void>
    optimise(request: OptimiseRequest): Promise<OptimiseJob>
    optimisedPath(projectId: string, mediaId: string, fingerprint: MediaFingerprint): Promise<string | null>
    jobs(): Promise<OptimiseJob[]>
    cancelJob(jobId: string): Promise<void>
    onJobUpdate(listener: (job: OptimiseJob) => void): () => void
    /** Path of a file dropped from Finder. */
    pathForFile(file: File): string
  }
  presets: {
    read(): Promise<unknown>
    write(data: unknown): Promise<void>
  }
  /** The effects menu (M19), shared by every project: favourites and your own beat effects. */
  effectsMenu: {
    read(): Promise<unknown>
    write(data: unknown): Promise<void>
  }
  /** The gradient library (M13), shared by every project; .grd files in and out. */
  gradients: {
    read(): Promise<unknown>
    write(data: unknown): Promise<void>
    /** Asks for .grd files and reads them (they're never changed); [] if cancelled. */
    chooseImport(): Promise<Array<{ name: string; bytes: Uint8Array }>>
    /** Asks where to save a .grd and writes it; the path, or null if cancelled. */
    export(name: string, bytes: Uint8Array): Promise<string | null>
  }
  /** Preview renders in the project's cache (M9): one JPEG per frame, by frame key. */
  renders: {
    list(projectId: string): Promise<string[]>
    read(projectId: string, key: string): Promise<ArrayBuffer | null>
    /** Returns previews let go of to stay within the size limit (any project). */
    write(projectId: string, key: string, data: ArrayBuffer): Promise<Array<{ projectId: string; key: string }>>
  }
  /** Audio analysis results in the project's cache (M8). */
  analysis: {
    read(projectId: string, key: string): Promise<ArrayBuffer | null>
    write(projectId: string, key: string, data: ArrayBuffer): Promise<void>
  }
  /** Stem separation (W3): whether it's set up, a song's stems (paths), and a stem as mono samples. */
  stems: {
    /** Whether it's set up, the separators set up, best first (W4.2: BS-RoFormer-SW, then htdemucs), and whether the drum transcriber is (W4.3). */
    status(): Promise<{ ready: boolean; detail: string | null; separators: StemSeparator[]; transcriber: boolean; beats: boolean; bass: boolean }>
    /** The bass note starts (seconds in the song file) in the bass stem separated under `key` (W4.4), and those only one ear heard. */
    bassHits(projectId: string, key: string): Promise<{ bass: number[]; oneCheck: number[] }>
    /** Beat This!'s beats and downbeats in a song file, and where its music starts (seconds; W4.5), kept under `key`. */
    beats(projectId: string, input: string, key: string): Promise<{ beats: number[]; downbeats: number[]; firstSound: number }>
    separate(projectId: string, input: string, key: string, separator: StemSeparator): Promise<Record<'drums' | 'bass' | 'vocals' | 'other', string>>
    /** The drum transcriber's hits (seconds in the song file) in the drums stem separated under `key` (W4.3). */
    drumHits(projectId: string, key: string): Promise<Partial<Record<'kick' | 'clap' | 'hihat' | 'toms' | 'cymbals', number[]>> & { oneCheck?: Partial<Record<'kick' | 'clap' | 'hihat', number[]>> }>
    /** Your answer on a doubtful cube (W4.6): kept or deleted, at that moment of the song file; saved with the bench's answers. */
    answer(entry: { song: string; fingerprint: string; kind: 'kick' | 'clap' | 'hihat' | 'bass'; seconds: number; kept: boolean }): Promise<void>
    pcm(path: string, rate: number): Promise<ArrayBuffer>
    onProgress(listener: (line: string) => void): () => void
    /** The detection models in .stems/ (decision 119): their parts and sizes, and whether separation works. */
    models(): Promise<{ root: string; total: number; parts: Array<{ name: string; bytes: number }>; ready: boolean }>
    deleteModels(): Promise<void>
    /** Runs the setup (downloads); resolves with its exit code, 0 when it worked. */
    setUp(): Promise<number>
    onSetupLine(listener: (line: string) => void): () => void
  }
  export: {
    chooseFile(suggestedName: string, extension: string): Promise<string | null>
    begin(request: ExportBegin): Promise<string>
    audio(id: string, samples: Uint8Array): Promise<void>
    startVideo(id: string): Promise<void>
    frame(id: string, bytes: Uint8Array): Promise<void>
    finish(id: string): Promise<ExportResult>
    cancel(id: string): Promise<void>
  }
  /** AI matting (M17): MatAnyone 2's setup and the speed test. */
  matting: {
    status(): Promise<MattingStatus>
    /** Runs npm run matting-setup's script; resolves with its exit code, 0 when it worked. */
    setUp(): Promise<number>
    onLine(listener: (line: string) => void): () => void
    bench(video: string, frames: number, sizes: number[]): Promise<MattingBench>
    /** The project's finished mattes (mattes/ in its cache). */
    list(projectId: string): Promise<MatteFile[]>
    /** SAM 2.1's outline on one frame (RGBA, width × height) inside the rough shape (one byte a pixel). */
    outline(width: number, height: number, frame: Uint8Array, rough: Uint8Array): Promise<MatteOutline>
    /** Starts a matte; then every frame in order (RGBA at the working size), then finish. */
    begin(request: MatteBegin): Promise<string>
    frame(id: string, index: number, rgba: Uint8Array): Promise<void>
    finish(id: string): Promise<MatteFile>
    cancel(id: string): Promise<void>
    onProgress(listener: (progress: MatteProgress) => void): () => void
  }
  /** Datamosh Bake (M15): FFglitch's state, and bakes made from frames sent here. */
  bake: {
    status(): Promise<BakeStatus>
    /** Runs npm run ffglitch-setup's script; resolves with its exit code, 0 when it worked. */
    setUp(): Promise<number>
    onSetupLine(listener: (line: string) => void): () => void
    list(projectId: string): Promise<BakeFile[]>
    begin(request: BakeBegin): Promise<string>
    frame(id: string, which: 'picture' | 'motion', bytes: Uint8Array): Promise<void>
    finish(id: string): Promise<BakeFile>
    cancel(id: string): Promise<void>
    onProgress(listener: (progress: BakeProgress) => void): () => void
  }
  cache: {
    registerProject(projectId: string, name: string, path: string): Promise<void>
    usage(): Promise<{ root: string; projects: CacheProjectUsage[] }>
    clear(projectId: string, category: CacheCategory | 'all'): Promise<void>
    /** Preview renders' size limit and how much they take now (all projects), bytes. */
    previewLimit(): Promise<{ limit: number; used: number }>
    setPreviewLimit(bytes: number): Promise<Array<{ projectId: string; key: string }>>
    reveal(): Promise<void>
    chooseLocation(): Promise<{ root: string; previous: string } | null>
  }
  ui: {
    /** SF Symbols drawn by macOS for the interface icons (see shared/symbols.ts). */
    symbols(): Promise<SymbolSet>
  }
  snapshot: {
    /** Present only when the app was started with --snapshot (automated UI screenshots). */
    scenario: string | null
    tempProjectPath(): Promise<string>
    simulateCrash(): Promise<void>
    /** Files in the repo's media/test folder (snapshot runs only). */
    testMedia(): Promise<string[]>
    referenceClips(): Promise<string[]>
    /** media/heavy: many files and big stills for the heavy-condition tests. */
    heavyMedia(): Promise<string[]>
    /** The detection bench's answer keys (media/bench/keys/*.json), audio paths resolved. */
    benchKeys(): Promise<BenchKey[]>
    /** The .cube files in ../Reference Materials/Look LUTs (read only), for the Look LUT GPU test. */
    referenceLooks(): Promise<Array<{ name: string; text: string }>>
    /** The repo's own test look LUT (src/engine/colour/fixtures/test-look.cube). */
    testLook(): Promise<string>
    /** Your .grd files and Photoshop renders in ../Reference Materials/Gradients (read only), for the fidelity check. */
    referenceGradients(): Promise<{ libraries: Array<{ name: string; bytes: Uint8Array }>; renders: Array<{ name: string; bytes: Uint8Array }> }>
    analyseExport(path: string, xs: number[]): Promise<ExportAnalysis | null>
    /** renders/export/<name> (snapshot mode only). */
    exportPath(name: string): Promise<string | null>
    /** The M17 test clip (a figure crossing a room) and its true matte, made once into media/test. */
    matteFigure(): Promise<{ video: string; truth: string; width: number; height: number; frames: number; fps: number }>
    /** An export against its clip × its AI Matte, on the clip's area of the frame. */
    checkMatteExport(exported: string, footage: string, matte: string, crop: string, width: number, height: number): Promise<{ frames: number; exportFrames: number; meanError: number; worstError: number; worstFrame: number; outsideMean: number }>
    /** A one-person matte on media/test/bgremover_left.mp4 against the reference of everyone, with a comparison sheet. */
    scoreReference(matte: string, frames: number[]): Promise<{ frames: number; framesWithMatte: number; meanPrecision: number | null; worstPrecision: number | null; meanPersonIou: number | null; medianPersonIou: number | null; precision: Array<number | null>; personIou: Array<number | null>; sheet: string }>
    /** One frame of the test clip's true matte (1280 × 720, one byte a pixel). */
    matteTruth(frame: number): Promise<Uint8Array>
    /** A matte against the true one: overlap (IoU) per frame and mean error. */
    scoreMatte(matte: string, truth: string, width: number, height: number): Promise<{ frames: number; meanIou: number; worstIou: number; worstFrame: number; meanError: number; ious: number[] }>
    ready(): Promise<void>
    /** Saves a JSON report next to the screenshot (renders/ui/<scenario>.json). */
    report(data: unknown): Promise<void>
  }
}

/** A song for the detection bench (W4.1) and its true hits in seconds, by kind of channel (none: run and counted only). */
export interface BenchKey {
  name: string
  /** Where the song and its answers come from. */
  source: string
  /** The song file (only read). */
  audio: string
  /** Its tempo when known; otherwise the Control Panel's tempo detection finds it. */
  bpm: number | null
  downbeat: number | null
  /** The true grid when known but left for detection to find (W4.5): your DAW's tempo, bar 1 in seconds. */
  grid: { bpm: number; downbeat: number; note: string } | null
  /** Your answers on this song's doubtful cubes (W4.6), by channel: how many you kept and deleted. */
  answers?: Partial<Record<'kick' | 'clap' | 'hihat' | 'bass', { kept: number; deleted: number }>> | null
  hits: Partial<Record<'kick' | 'clap' | 'hihat' | 'bass', number[]>> | null
}

/** Stem separators (W4.2), best first: BS-RoFormer-SW (six stems, through mlx-audio-separator), htdemucs (Demucs, through demucs-mlx). */
export type StemSeparator = 'bs-roformer-sw' | 'htdemucs'
