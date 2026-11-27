import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { access, constants, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { app, ipcMain, type WebContents } from 'electron'
import { frameRateValue } from '../../engine/time'
import type { MatteBegin, MatteFile, MatteOutline, MatteProgress, MattingBench, MattingStatus } from '../../shared/ipc'
import type { CacheService } from '../cache/cache-service'
import { findTool } from '../media/ffmpeg'
import { probeFile } from '../media/media-files'

/**
 * AI matting (M17, MatAnyone 2): its Python environment in .matting/ (npm run matting-setup,
 * or Set Up from the app), and the speed test. MatAnyone 2 and its model are under the S-Lab
 * License 1.0: non-commercial use only.
 */

function root(): string {
  return app.getAppPath()
}

function paths() {
  const base = join(root(), '.matting')
  return { python: join(base, 'venv', 'bin', 'python'), model: join(base, 'models', 'matanyone2.pth'), sam: join(base, 'models', 'sam2.1_hiera_small.pt'), scripts: join(root(), 'scripts', 'matting') }
}

export async function mattingStatus(): Promise<MattingStatus> {
  const { python, model, sam } = paths()
  try {
    await access(python, constants.X_OK)
    await access(model, constants.R_OK)
    await access(sam, constants.R_OK)
    await access(join(root(), '.matting', 'src', 'COMMIT'), constants.R_OK)
    return { ready: true, detail: null }
  } catch {
    return { ready: false, detail: 'AI matting isn’t set up on this Mac yet. In Terminal, in the ginosa folder: npm run matting-setup (about 750 MB).' }
  }
}

/** What's running (the setup, the speed test, a matte): stopped when ginosa quits, so nothing is left behind. */
const running = new Set<ChildProcess>()
app.on('will-quit', () => {
  for (const child of running) child.kill('SIGKILL')
})
process.on('exit', () => {
  for (const child of running) child.kill('SIGKILL')
})

/** Runs a command, sending each line it prints to `line`; resolves with its exit code and what it printed on stdout. */
function run(command: string, args: string[], env: NodeJS.ProcessEnv, line: (text: string) => void): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root(), env, stdio: ['ignore', 'pipe', 'pipe'] })
    running.add(child)
    child.on('exit', () => running.delete(child))
    let stdout = ''
    const read = (chunk: Buffer, keep: boolean) => {
      const text = chunk.toString()
      if (keep) stdout += text
      // eslint-disable-next-line no-control-regex
      for (const l of text.replace(/\x1b\[[0-9;]*m/g, '').split(/[\r\n]+/)) {
        if (!l.trim()) continue
        line(l.trim())
        // In the terminal too (and the agent runner's log), for when something stalls.
        console.log(`[matting] ${l.trim()}`)
      }
    }
    child.stdout.on('data', (c: Buffer) => read(c, true))
    child.stderr.on('data', (c: Buffer) => read(c, false))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? -1, stdout }))
  })
}

/** PATH with FFmpeg's folder first, so the Python side finds it too. */
async function toolEnv(): Promise<NodeJS.ProcessEnv> {
  const ffmpeg = await findTool('ffmpeg')
  return { ...process.env, PATH: [dirname(ffmpeg), process.env['PATH'] ?? ''].join(delimiter), PYTORCH_ENABLE_MPS_FALLBACK: '1' }
}

// ---- The M17 test (snapshot runs only) -----------------------------------------------------

/** The test clip of a figure and its true matte (made once, in media/test), and scoring a matte against it. */
function registerMattingTestIpc(): void {
  ipcMain.handle('snapshot:matteFigure', async () => {
    const dir = join(process.cwd(), 'media', 'test')
    const video = join(dir, 'matte_figure.mp4')
    const truth = join(dir, 'matte_figure_truth.raw')
    // Made whole before (a run that stopped part-way leaves them short).
    const made = await Promise.all([stat(video), stat(truth)]).then(([v, t]) => v.size > 0 && t.size === 1280 * 720 * 100, () => false)
    if (!made) {
      const { python, scripts } = paths()
      const { code, stdout } = await run(python, [join(scripts, 'make-figure.py'), dir], await toolEnv(), () => undefined)
      if (code !== 0) throw new Error(`make-figure.py stopped (exit ${code}): ${stdout.slice(-400)}`)
    }
    return { video, truth, width: 1280, height: 720, frames: 100, fps: 25 }
  })
  ipcMain.handle('snapshot:matteTruth', async (_event, frame: number) => {
    const size = 1280 * 720
    const handle = await open(join(process.cwd(), 'media', 'test', 'matte_figure_truth.raw'), 'r')
    try {
      const bytes = new Uint8Array(size)
      await handle.read(bytes, 0, size, frame * size)
      return bytes
    } finally {
      await handle.close()
    }
  })
  /** A matte of one person on real footage against a reference of everyone (media/test/bgremover_*), with a comparison sheet in renders/ui. */
  ipcMain.handle('snapshot:scoreReference', async (_event, matte: string, frames: number[]) => {
    const dir = join(process.cwd(), 'media', 'test')
    const sheet = join(process.cwd(), 'renders', 'ui', 'aimattereal-compare.png')
    const { python, scripts } = paths()
    const { code, stdout } = await run(python, [join(scripts, 'score-reference.py'), matte, join(dir, 'bgremover_reference.raw.gz'), join(dir, 'bgremover_left.mp4'), '800', '600', sheet, frames.join(',')], await toolEnv(), () => undefined)
    const last = stdout.trim().split('\n').pop() ?? ''
    if (code !== 0 || !last.startsWith('{')) throw new Error(`score-reference.py stopped (exit ${code})`)
    return { ...(JSON.parse(last) as object), sheet }
  })
  /** An export against clip × matte (its clip area: `crop` as FFmpeg's w:h:x:y). */
  ipcMain.handle('snapshot:checkMatteExport', async (_event, exported: string, footage: string, matte: string, crop: string, width: number, height: number) => {
    const { python, scripts } = paths()
    const { code, stdout } = await run(python, [join(scripts, 'check-export.py'), exported, footage, matte, crop, String(width), String(height)], await toolEnv(), () => undefined)
    const last = stdout.trim().split('\n').pop() ?? ''
    if (code !== 0 || !last.startsWith('{')) throw new Error(`check-export.py stopped (exit ${code})`)
    return JSON.parse(last) as unknown
  })
  ipcMain.handle('snapshot:scoreMatte', async (_event, matte: string, truth: string, width: number, height: number) => {
    const { python, scripts } = paths()
    const { code, stdout } = await run(python, [join(scripts, 'score.py'), matte, truth, String(width), String(height)], await toolEnv(), () => undefined)
    const last = stdout.trim().split('\n').pop() ?? ''
    if (code !== 0 || !last.startsWith('{')) throw new Error(`score.py stopped (exit ${code})`)
    return JSON.parse(last) as unknown
  })
}

// ---- Mattes ---------------------------------------------------------------------------------

/**
 * A matte being made: the interface sends the clip's frames in order (at the working size, as
 * RGBA); those before the key frame wait in a file, the rest go straight to matte.py, which
 * mattes forwards from the key frame as they come; at the end the waiting frames go in, nearest
 * the key frame first, for its backward pass. matte.py writes each frame's matte into alpha.raw;
 * FFmpeg then writes it as H.264 (the matte as brightness) into the project's cache as
 * mattes/<key>.mp4, with <key>.json beside it. The temporary folder goes when the job ends.
 */
interface MatteJob {
  id: string
  request: MatteBegin
  temp: string
  child: ChildProcessWithoutNullStreams
  exited: Promise<number>
  before: FileHandle
  sent: number
  received: number
  stderr: string
  result: { ok: boolean; error?: string; seconds?: number; outline?: { score: number; insideRough: number } } | null
  aborted: boolean
  sender: WebContents
}

const matteJobs = new Map<string, MatteJob>()

function frameBytes(request: MatteBegin): number {
  return request.width * request.height * 4
}

/** One frame into matte.py: its number, then its pixels (waits while matte.py catches up). */
async function feed(job: MatteJob, index: number, rgba: Uint8Array): Promise<void> {
  if (job.child.exitCode !== null) throw new Error(job.result?.error ?? `The matting stopped: ${job.stderr.trim().split('\n').pop() ?? 'unknown error'}`)
  const head = Buffer.alloc(4)
  head.writeInt32LE(index, 0)
  job.child.stdin.write(head)
  if (!job.child.stdin.write(rgba)) await Promise.race([once(job.child.stdin, 'drain'), job.exited])
  job.sent++
}

async function stopMatte(job: MatteJob): Promise<void> {
  job.aborted = true
  job.child.kill('SIGKILL')
  matteJobs.delete(job.id)
  await job.before.close().catch(() => undefined)
  await rm(job.temp, { recursive: true, force: true })
}

async function finishMatte(job: MatteJob, cache: CacheService): Promise<MatteFile> {
  const { request, temp } = job
  const size = frameBytes(request)
  if (job.received !== request.frames) throw new Error(`Only ${job.received} of ${request.frames} frames arrived`)
  // The frames before the key frame, nearest first, for the backward pass.
  const buffer = Buffer.alloc(size)
  for (let i = request.keyFrame - 1; i >= 0; i--) {
    if (job.aborted) throw new Error('Cancelled')
    await job.before.read(buffer, 0, size, i * size)
    await feed(job, i, buffer)
  }
  job.child.stdin.end()
  const code = await job.exited
  if (job.aborted) throw new Error('Cancelled')
  if (code !== 0 || !job.result?.ok) throw new Error(job.result?.error ?? `The matting stopped (exit ${code}): ${job.stderr.trim().split('\n').slice(-2).join(' ')}`)
  job.sender.send('matting:progress', { id: job.id, stage: 'encoding', done: request.frames, frames: request.frames } satisfies MatteProgress)
  const dir = await cache.categoryDir(request.projectId, 'mattes')
  const output = join(dir, `${request.key}.mp4`)
  const partial = join(temp, 'matte.mp4')
  const rate = `${request.rate.num}/${request.rate.den}`
  const gop = Math.max(1, Math.round(frameRateValue(request.rate) / 2))
  // prettier-ignore
  const args = [
    '-hide_banner', '-nostdin', '-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${request.width}x${request.height}`, '-r', rate, '-i', join(temp, 'alpha.raw'),
    '-frames:v', String(request.frames), '-vf', 'format=yuv420p', '-r', rate,
    // Fine detail (hair) kept: a low CRF; a keyframe every half second, so seeking is quick.
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '10', '-profile:v', 'high', '-g', String(gop),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-an', '-movflags', '+faststart', '-f', 'mp4', partial
  ]
  const encoded = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    void findTool('ffmpeg').then((ffmpeg) => {
      const child = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] })
      running.add(child)
      let stderr = ''
      child.stderr.on('data', (c: Buffer) => (stderr = (stderr + c.toString()).slice(-8000)))
      child.on('error', reject)
      child.on('close', (c) => {
        running.delete(child)
        resolve({ code: c ?? -1, stderr })
      })
    }, reject)
  })
  if (encoded.code !== 0) throw new Error(`Writing the matte failed: ${encoded.stderr.trim().split('\n').pop() ?? `exit ${encoded.code}`}`)
  await rename(partial, output).catch(async () => writeFile(output, await readFile(partial)))
  const probe = await probeFile(output)
  if (!probe.ok) throw new Error(`The matte can't be read back: ${probe.error}`)
  const file: MatteFile = { key: request.key, path: output, frames: request.frames, info: probe.file.info, size: (await stat(output)).size, outline: job.result.outline, seconds: job.result.seconds }
  await writeFile(join(dir, `${request.key}.json`), JSON.stringify(file))
  return file
}

export function registerMattingIpc(cache: CacheService, snapshot = false): void {
  if (snapshot) registerMattingTestIpc()

  ipcMain.handle('matting:status', () => mattingStatus())

  ipcMain.handle('matting:setUp', async (event) => {
    const { code } = await run('bash', [join(root(), 'scripts', 'matting-setup.sh')], await toolEnv(), (l) => event.sender.send('matting:setupLine', l))
    return code
  })

  /** The speed test: MatAnyone 2 on `video`'s first `frames` frames at each working size. */
  ipcMain.handle('matting:bench', async (event, video: string, frames: number, sizes: number[]): Promise<MattingBench> => {
    const { python, model, scripts } = paths()
    const { code, stdout } = await run(python, [join(scripts, 'bench.py'), model, video, String(frames), sizes.join(',')], await toolEnv(), (l) => event.sender.send('matting:setupLine', l))
    const last = stdout.trim().split('\n').pop() ?? ''
    if (code !== 0 || !last.startsWith('{')) throw new Error(`The speed test stopped (exit ${code})`)
    return JSON.parse(last) as MattingBench
  })

  /** The mattes in a project's cache, from the notes written beside them. */
  ipcMain.handle('matting:list', async (_event, projectId: string): Promise<MatteFile[]> => {
    const dir = await cache.categoryDir(projectId, 'mattes')
    const out: MatteFile[] = []
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!/^[0-9a-f]{16}\.json$/.test(name)) continue
      try {
        const file = JSON.parse(await readFile(join(dir, name), 'utf8')) as MatteFile
        if (file.path === join(dir, `${file.key}.mp4`) && (await stat(file.path)).size === file.size) out.push(file)
      } catch {
        // A matte without its video, or a note that can't be read: not a matte.
      }
    }
    return out
  })

  /** SAM 2.1's outline on one frame (Show Outline), before a matte is made. */
  ipcMain.handle('matting:outline', async (_event, width: number, height: number, frame: Uint8Array, rough: Uint8Array): Promise<MatteOutline> => {
    const status = await mattingStatus()
    if (!status.ready) return { ok: false, error: status.detail ?? 'AI matting isn’t set up' }
    if (frame.byteLength !== width * height * 4 || rough.byteLength !== width * height) return { ok: false, error: 'The frame and rough shape don’t match their size' }
    const { python, sam, scripts } = paths()
    const temp = await mkdtemp(join(tmpdir(), 'ginosa-outline-'))
    try {
      await writeFile(join(temp, 'frame.rgba'), frame)
      await writeFile(join(temp, 'rough.raw'), rough)
      const { code, stdout } = await run(python, [join(scripts, 'outline.py'), sam, String(width), String(height), join(temp, 'frame.rgba'), join(temp, 'rough.raw'), join(temp, 'outline.raw')], await toolEnv(), () => undefined)
      const last = stdout.trim().split('\n').pop() ?? ''
      if (!last.startsWith('{')) return { ok: false, error: `The outline stopped (exit ${code})` }
      const result = JSON.parse(last) as MatteOutline
      if (result.ok) {
        result.mask = new Uint8Array(await readFile(join(temp, 'outline.raw')))
        for (const [i, c] of (result.candidates ?? []).entries()) c.mask = new Uint8Array(await readFile(join(temp, `outline.raw.${i}`)).catch(() => Buffer.alloc(0)))
      }
      return result
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  })

  ipcMain.handle('matting:begin', async (event, request: MatteBegin) => {
    const status = await mattingStatus()
    if (!status.ready) throw new Error(status.detail ?? 'AI matting isn’t set up')
    if (!/^[0-9a-f]{16}$/.test(request.key)) throw new Error('bad matte key')
    if (request.frames <= 0 || request.keyFrame < 0 || request.keyFrame >= request.frames) throw new Error('The matte’s outline frame isn’t on its clip')
    if (request.rough.byteLength !== request.width * request.height) throw new Error('The rough shape doesn’t match the working size')
    await findTool('ffmpeg')
    const { python, model, sam, scripts } = paths()
    const id = globalThis.crypto.randomUUID()
    const temp = await mkdtemp(join(tmpdir(), 'ginosa-matte-'))
    await writeFile(join(temp, 'rough.raw'), request.rough)
    // Every frame's matte goes in its place in alpha.raw (made full size now, so it can be written in any order).
    const alpha = await open(join(temp, 'alpha.raw'), 'w')
    await alpha.truncate(request.width * request.height * request.frames)
    await alpha.close()
    const before = await open(join(temp, 'before.rgba'), 'w+')
    // prettier-ignore
    const child = spawn(python, [join(scripts, 'matte.py'), model, sam, String(request.width), String(request.height), String(request.frames), String(request.keyFrame), join(temp, 'rough.raw'), join(temp, 'alpha.raw')], { cwd: root(), env: await toolEnv(), stdio: ['pipe', 'pipe', 'pipe'] })
    running.add(child)
    const job: MatteJob = { id, request, temp, child, exited: new Promise((resolve) => child.on('close', (code) => resolve(code ?? -1))), before, sent: 0, received: 0, stderr: '', result: null, aborted: false, sender: event.sender }
    void job.exited.then(() => running.delete(child))
    child.stdin.on('error', () => undefined) // reported through the exit code
    let pending = ''
    child.stdout.on('data', (chunk: Buffer) => {
      pending += chunk.toString()
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('{')) continue
        const message = JSON.parse(line) as { stage?: MatteProgress['stage']; done?: number; ok?: boolean; error?: string; seconds?: number; outline?: { score: number; insideRough: number } }
        if (message.ok !== undefined) job.result = { ok: message.ok, error: message.error, seconds: message.seconds, outline: message.outline }
        if (message.stage) event.sender.send('matting:progress', { id, stage: message.stage, done: 0, frames: request.frames } satisfies MatteProgress)
        if (message.done !== undefined) event.sender.send('matting:progress', { id, stage: 'matting', done: message.done, frames: request.frames } satisfies MatteProgress)
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      job.stderr = (job.stderr + text).slice(-16_000)
      for (const l of text.split(/[\r\n]+/)) if (l.trim()) console.log(`[matting] ${l.trim()}`)
    })
    matteJobs.set(id, job)
    return id
  })

  ipcMain.handle('matting:frame', async (_event, id: string, index: number, rgba: Uint8Array) => {
    const job = matteJobs.get(id)
    if (!job) throw new Error('That matte was cancelled')
    const size = frameBytes(job.request)
    if (rgba.byteLength !== size) throw new Error('A frame of the wrong size')
    if (index !== job.received) throw new Error(`Frame ${index} came where frame ${job.received} was expected`)
    job.received++
    // Before the key frame: kept for the backward pass. From it on: matted as it comes.
    if (index < job.request.keyFrame) await job.before.write(rgba, 0, size, index * size)
    else await feed(job, index, rgba)
  })

  ipcMain.handle('matting:finish', async (_event, id: string): Promise<MatteFile> => {
    const job = matteJobs.get(id)
    if (!job) throw new Error('That matte was cancelled')
    try {
      return await finishMatte(job, cache)
    } finally {
      await stopMatte(job)
    }
  })

  ipcMain.handle('matting:cancel', async (_event, id: string) => {
    const job = matteJobs.get(id)
    if (job) await stopMatte(job)
  })
}
