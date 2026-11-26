import { spawn, type ChildProcess } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { app, ipcMain } from 'electron'
import type { MattingBench, MattingStatus } from '../../shared/ipc'
import { findTool } from '../media/ffmpeg'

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
  return { python: join(base, 'venv', 'bin', 'python'), model: join(base, 'models', 'matanyone2.pth'), scripts: join(root(), 'scripts', 'matting') }
}

export async function mattingStatus(): Promise<MattingStatus> {
  const { python, model } = paths()
  try {
    await access(python, constants.X_OK)
    await access(model, constants.R_OK)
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

export function registerMattingIpc(): void {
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
}
