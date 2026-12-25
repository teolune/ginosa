import type { ExportSettings } from '@engine/export/export-settings'
import { effectsIn, LIBRARY_CATEGORIES } from '@engine/effects/library'
import { secondsToTicks } from '@engine/time'
import { setBeatGrid } from '@engine/timeline/audio-edits'
import { BEAT_EFFECTS } from '@engine/timeline/beat-effects'
import { placeMedia, setClipProperties } from '@engine/timeline/edits'
import { setAnimated, setValue } from '@engine/timeline/keyframe-edits'
import { addRackRows, setRackCubes, STARTER_ROWS } from '@engine/timeline/rack-edits'
import { channelEffects } from '@engine/timeline/rack-links'
import { frameTicks } from '@engine/timeline/timeline'
import { EFFECTS } from '../../../effects/registry'
import { modulationController } from '../audio/modulation-controller'
import { exporter } from '../playback/exporter'
import { projectController } from '../state/project-controller'
import { workspaceController } from '../state/workspace'
import { timelineController } from '../timeline/timeline-controller'
import { effectsController } from './effects-controller'

/**
 * The effects menu, used as you would (M19): the tiles and what's in them, a beat effect and an ordinary
 * effect dragged onto channels, one made with +, presets stepped through in Effect Controls, stars,
 * search, and an export that must flash exactly on the kick's cubes.
 */
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)
const $$ = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)]

/** Types into a React input. */
function type(input: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}

export async function effectsMenuTest(finish: 'beat' | 'editor' | 'presets'): Promise<Record<string, unknown>> {
  const reasons: string[] = []
  const check = (ok: boolean, reason: string) => {
    if (!ok) reasons.push(reason)
    return ok
  }
  const s = secondsToTicks
  const sequence = () => projectController.project!.sequence
  const dispatch = (command: Parameters<typeof projectController.dispatch>[0]) => {
    if (!projectController.dispatch(command)) throw new Error(`${command.label}: ${projectController.lastError}`)
  }
  const patches = projectController.project!.media.find((m) => m.name === 'patches_rec709')
  if (!patches) throw new Error('patches_rec709 is missing (npm run test-media)')
  const v1 = sequence().tracks.find((t) => t.kind === 'video')!.id
  dispatch(placeMedia({ mediaId: patches.id, sourceIn: 0, sourceOut: s(2), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  dispatch(setBeatGrid({ bpm: 120, downbeat: 0, beatsPerBar: 4 }))
  dispatch(addRackRows(STARTER_ROWS.slice(0, 3)))
  const [kick, clap] = sequence().rack.rows.map((r) => r.id) as [string, string]
  const section = sequence().rack.sections[0]!.id
  dispatch(setRackCubes(section, kick, [2, 8, 12], true))
  dispatch(setRackCubes(section, clap, [4], true))

  // 1. The tiles, and every effect once.
  workspaceController.open('effects-library')
  workspaceController.focus('effects-library')
  workspaceController.open('channel-rack')
  await wait(700)
  const tiles = $$('.fx-tile')
  check(tiles.length === LIBRARY_CATEGORIES.length, `${tiles.length} tiles`)
  check(new Set(tiles.map((t) => t.style.backgroundImage)).size === tiles.length && tiles.every((t) => t.style.backgroundImage.length > 2000), 'a tile has no picture of its own')
  const open = async (id: string) => {
    $<HTMLButtonElement>(`.fx-tile[data-category="${id}"]`)!.click()
    await wait(60)
    return $$('.fx-list .fx-item[data-item]').map((i) => i.dataset['item']!)
  }
  const listed: string[] = []
  for (const c of ['colour', 'time', 'glitch', 'impact', 'texture', 'lofi'] as const) {
    const items = await open(c)
    check(items.length === effectsIn(c).length, `${c} lists ${items.length} effects`)
    listed.push(...items)
  }
  check(JSON.stringify([...listed].sort()) === JSON.stringify(EFFECTS.map((e) => `effect:${e.id}`).sort()), 'the tiles don’t list every effect exactly once')
  const clipped = tiles.filter((t) => t.querySelector<HTMLElement>('.fx-tile-name')!.scrollWidth > t.querySelector<HTMLElement>('.fx-tile-name')!.clientWidth + 1).map((t) => t.dataset['category'])
  check(clipped.length === 0, `tile names are cut off: ${clipped.join(', ')}`)

  // 2. Dragging, with the browser's own drag events.
  const drag = async (key: string, rowId: string) => {
    const item = $(`.fx-item[data-item="${key}"]`)
    const row = $(`.rack-row[data-row="${rowId}"]`)
    if (!item || !row) throw new Error(`${!item ? key : 'the channel'} isn’t on screen`)
    const data = new DataTransfer()
    const at = (target: Element) => {
      const r = target.getBoundingClientRect()
      return { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + 60, clientY: r.top + r.height / 2 }
    }
    item.dispatchEvent(new DragEvent('dragstart', at(item)))
    await wait(120)
    const offered = $$('.rack-row.can-drop').length
    const cube = row.querySelector('.rack-cube')!
    const over = new DragEvent('dragover', at(cube))
    cube.dispatchEvent(over)
    await wait(80)
    const lit = $$('.rack-row.drop').map((r) => r.dataset['row'])
    cube.dispatchEvent(new DragEvent('drop', at(cube)))
    item.dispatchEvent(new DragEvent('dragend', at(item)))
    await wait(200)
    check(offered === sequence().rack.rows.length, `${key}: ${offered} channels offered while dragging`)
    check(over.defaultPrevented && lit.length === 1 && lit[0] === rowId, `${key}: the channel under the pointer didn’t light up (${lit.join(', ') || 'none'})`)
    check($$('.rack-row.can-drop, .rack-row.drop').length === 0, `${key}: the rack still looks ready for a drop`)
  }
  const linked = (rowId: string) => channelEffects(sequence(), rowId).flatMap((g) => g.values.map((v) => `${g.name} › ${v.label} ${v.link.max[0]}`))
  const beats = await open('beat')
  check(beats.length === BEAT_EFFECTS.length, `On the Beat lists ${beats.length}`)
  await drag('beat:flash', kick)
  check(JSON.stringify(linked(kick)) === JSON.stringify(['Basic Correction › Exposure 2']), `Flash on Kick linked ${linked(kick).join(', ') || 'nothing'}`)
  const layer = () => sequence().clips.find((c) => c.name === 'Kick effects')
  check(Boolean(layer()?.adjustment && layer()!.start === 0 && layer()!.duration === s(2)), 'Flash isn’t on a layer over the whole song')
  check(timelineController.selection.has(layer()?.id ?? ''), 'the channel’s layer isn’t selected after the drop')

  // 3. The export flashes on the kick's cubes and nowhere else.
  modulationController.refresh()
  const settings: ExportSettings = { format: 'h264', container: 'mp4', bitrateMbps: 40, keyframeSeconds: 1 }
  const path = (await window.ginosa.snapshot.exportPath('effects-menu-flash.mp4'))!
  if (!(await exporter.run(projectController.project!, settings, path))) throw new Error('the export failed')
  const fps = s(1) / frameTicks(sequence())
  const frames = Math.round(2 * fps)
  const rows = (await window.ginosa.snapshot.analyseExport(path, [192]))!.rows.slice(0, frames)
  const flashes = rows.flatMap((row, j) => (j > 0 && row[0]![1]! - rows[j - 1]![0]![1]! > 0.05 ? [j] : []))
  const expected = [2, 8, 12].map((step) => Math.ceil(step * 0.125 * fps - 1e-9))
  check(JSON.stringify(flashes) === JSON.stringify(expected), `the file flashes on frames ${flashes.join(', ')}; the cubes are on ${expected.join(', ')}`)

  // 4. An ordinary effect on another channel, from its own tile.
  await open('texture')
  await drag('effect:mosaic', clap)
  check(JSON.stringify(linked(clap)) === JSON.stringify(['Mosaic › Cell Size 6']), `Mosaic on Clap linked ${linked(clap).join(', ') || 'nothing'}`)

  // 5. Make your own: Exposure up 50%.
  await open('beat')
  $<HTMLButtonElement>('.fx-new')!.click()
  await wait(100)
  const save = () => $<HTMLButtonElement>('.beat-editor-actions .primary')!
  check(save().disabled, 'it could be saved without a name')
  type($<HTMLInputElement>('.beat-editor input[aria-label="Name"]')!, 'Exposure Up')
  type($<HTMLInputElement>('.beat-editor input[type="range"]')!, '50')
  await wait(80)
  const says = $('.beat-goes')?.textContent ?? ''
  check(/\+2\.5 stops → 2\.5 stops/.test(says), `the editor says “${says}”`)
  save().click()
  await wait(300)
  const mine = effectsController.menu.beats.find((b) => b.name === 'Exposure Up')
  check(mine?.moves[0]?.amount === 2.5, 'Exposure Up wasn’t kept')
  const stored = JSON.stringify(await window.ginosa.effectsMenu.read())
  check(stored.includes('Exposure Up'), 'Exposure Up isn’t in the menu’s file')
  check($$('.fx-list .fx-item[data-item]')[0]?.dataset['item'] === `beat:${mine?.id}`, 'yours aren’t at the top of On the Beat')
  await drag(`beat:${mine!.id}`, kick)
  check(JSON.stringify(linked(kick)) === JSON.stringify(['Basic Correction › Exposure 2', 'Basic Correction › Exposure 2.5']), `after dropping Exposure Up, Kick has ${linked(kick).join(', ')}`)
  check(sequence().clips.filter((c) => c.name === 'Kick effects').length === 1, 'the second effect made another layer')

  // 6. Another setting in the editor: the effect changes, and so do its settings.
  $<HTMLButtonElement>('.fx-new')!.click()
  await wait(80)
  type($<HTMLSelectElement>('.beat-editor select[aria-label="Effect"]')!, 'blur')
  await wait(80)
  check(/\+30% → 30%/.test($('.beat-goes')?.textContent ?? ''), `Blur in the editor says “${$('.beat-goes')?.textContent}”`)
  type($<HTMLSelectElement>('.beat-editor select[aria-label="Setting"]')!, 'mix')
  await wait(80)
  check(/\+100% → 100%/.test($('.beat-goes')?.textContent ?? ''), `Mix in the editor says “${$('.beat-goes')?.textContent}”`)
  ;[...$$<HTMLButtonElement>('.beat-editor-actions button')].find((b) => b.textContent === 'Cancel')!.click()
  await wait(80)

  // 7. Stars and search.
  $<HTMLButtonElement>('.fx-item[data-item="beat:blur"] .fx-star')!.click()
  await open('texture')
  $<HTMLButtonElement>('.fx-item[data-item="effect:grain"] .fx-star')!.click()
  await wait(80)
  const starred = await open('favourites')
  check(JSON.stringify([...starred].sort()) === JSON.stringify(['beat:blur', 'effect:grain']), `Favourites holds ${starred.join(', ')}`)
  type($<HTMLInputElement>('.fx-menu-search input')!, 'mosaic')
  await wait(80)
  const found = $$('.fx-list .fx-item[data-item]').map((i) => i.dataset['item'])
  check(found.includes('beat:mosaic') && found.includes('effect:mosaic'), `searching “mosaic” found ${found.join(', ')}`)

  // 8. Grain's presets, inside Effect Controls.
  await open('texture')
  const clipId = sequence().clips.find((c) => c.mediaId === patches.id)!.id
  timelineController.select([clipId], 'replace')
  await wait(100)
  $('.fx-item[data-item="effect:grain"]')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  // Effect Controls beside the menu (they share a dock).
  workspaceController.setDocked('effect-controls', false)
  await wait(400)
  const grain = () => sequence().clips.find((c) => c.id === clipId)!.effects[0]!
  const shown = () => $('.fx-preset-name')?.textContent?.replace('▾', '').trim()
  check(shown() === 'Default', `a new Grain’s preset is “${shown()}”`)
  $<HTMLButtonElement>('.fx-preset-step[aria-label^="Next"]')!.click()
  await wait(100)
  check(shown() === 'Fine 35 mm' && grain().params['amount'] === 12, `› gave “${shown()}”, amount ${grain().params['amount']}`)
  $<HTMLButtonElement>('.fx-preset-name')!.click()
  await wait(80)
  const options = $$<HTMLButtonElement>('.context-item')
  check(options[0]?.textContent === 'Default' && options.some((o) => o.textContent === '✓ Fine 35 mm'), `the preset menu has ${options.map((o) => o.textContent).join(', ')}`)
  options.find((o) => o.textContent === 'Super 8')!.click()
  await wait(100)
  check(shown() === 'Super 8' && grain().params['size'] === 2.8, `the menu gave “${shown()}”`)
  projectController.undo()
  await wait(80)
  check(shown() === 'Fine 35 mm', `one undo gave “${shown()}”`)
  projectController.redo()
  await wait(80)

  // How it's left, for the picture.
  if (finish !== 'beat') workspaceController.close('channel-rack')
  if (finish === 'beat') {
    await open('beat')
    timelineController.select([layer()!.id], 'replace')
    // A drag held over the kick.
    effectsController.setDraggingToRack(true)
    const row = $(`.rack-row[data-row="${kick}"] .rack-cube`)!
    const data = new DataTransfer()
    data.setData('application/x-ginosa-beat-effect', 'mosaic')
    row.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }))
  } else if (finish === 'editor') {
    await open('beat')
    $<HTMLButtonElement>('.fx-new')!.click()
    await wait(80)
    type($<HTMLInputElement>('.beat-editor input[aria-label="Name"]')!, 'Exposure Up')
    type($<HTMLInputElement>('.beat-editor input[type="range"]')!, '50')
  } else {
    await open('texture')
    $('.fx-stack')?.scrollIntoView({ block: 'start' })
  }
  await wait(200)
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, flashes, expected, tiles: tiles.map((t) => [t.dataset['category'], Math.round(t.getBoundingClientRect().width), Math.round(t.getBoundingClientRect().height)]) }
}

/**
 * Every beat effect that comes with ginosa, on the kick, exported and measured against the same shot
 * without it: the picture must change on the hit and be (nearly) untouched before it.
 */
export async function beatEffectsTest(): Promise<Record<string, unknown>> {
  const s = secondsToTicks
  const sequence = () => projectController.project!.sequence
  const dispatch = (command: Parameters<typeof projectController.dispatch>[0]) => {
    if (!projectController.dispatch(command)) throw new Error(`${command.label}: ${projectController.lastError}`)
  }
  const shot = projectController.project!.media.find((m) => m.kind === 'video')
  if (!shot) throw new Error('the test clip is missing (npm run test-media)')
  const v1 = sequence().tracks.find((t) => t.kind === 'video')!.id
  dispatch(placeMedia({ mediaId: shot.id, sourceIn: 0, sourceOut: s(1.4), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  // The whole picture slides sideways (about 12 px a frame), so Datamosh has motion to work with, tilted so its bars aren't already in order for Pixel Sort.
  const position = { clipId: sequence().clips[0]!.id, effectId: null, param: 'position' }
  dispatch(setAnimated(position, true, 0))
  dispatch(setValue(position, [1380, 540], s(1.36)))
  dispatch(setClipProperties([position.clipId], { motion: { scale: 200, rotation: 24 } }))
  dispatch(setBeatGrid({ bpm: 120, downbeat: 0, beatsPerBar: 4 }))
  dispatch(addRackRows([STARTER_ROWS[0]!]))
  const kick = sequence().rack.rows[0]!.id
  // One hit, at 0.75 s: frame 19 at 25 fps.
  dispatch(setRackCubes(sequence().rack.sections[0]!.id, kick, [6], true))
  const hit = Math.ceil(0.75 / (frameTicks(sequence()) / s(1)) - 1e-9)
  const xs = Array.from({ length: 318 }, (_, i) => 6 + i * 6)
  const settings: ExportSettings = { format: 'h264', container: 'mp4', bitrateMbps: 60, keyframeSeconds: 1 }
  const read = async (name: string) => {
    modulationController.refresh()
    const path = (await window.ginosa.snapshot.exportPath(`beat-${name}.mp4`))!
    if (!(await exporter.run(projectController.project!, settings, path))) throw new Error(`${name}: the export failed`)
    return (await window.ginosa.snapshot.analyseExport(path, xs))!.rows
  }
  const plain = await read('plain')
  // One with an Edge mask is measured where it shows: the outer 216 pixels at each side.
  const difference = (rows: number[][][], frame: number, edges: boolean) => {
    const at = xs.flatMap((x, i) => (edges && x > 216 && x < 1704 ? [] : [i]))
    return at.reduce((sum, i) => sum + Math.max(...rows[frame]![i]!.map((v, k) => Math.abs(v - plain[frame]![i]![k]!))), 0) / at.length
  }
  // Blob Tracking draws thin lines: there it's how many places changed a lot, not how much all of them did.
  const drawn = (rows: number[][][], frame: number) => xs.filter((_, i) => Math.max(...rows[frame]![i]!.map((v, k) => Math.abs(v - plain[frame]![i]![k]!))) > 0.15).length
  const reasons: string[] = []
  const results: Record<string, { before: number; onHit: number; after: number; drawn?: [number, number, number] }> = {}
  for (const beat of BEAT_EFFECTS) {
    if (!effectsController.putOnChannel(kick, beat)) throw new Error(`${beat.name}: ${projectController.lastError}`)
    const rows = await read(beat.id)
    projectController.undo()
    const round = (v: number) => Math.round(v * 1000) / 1000
    const before = round(Math.max(...Array.from({ length: hit }, (_, j) => difference(rows, j, Boolean(beat.edgeMask)))))
    const onHit = round(Math.max(...Array.from({ length: 6 }, (_, j) => difference(rows, hit + j, Boolean(beat.edgeMask)))))
    results[beat.name] = { before, onHit, after: round(difference(rows, plain.length - 1, Boolean(beat.edgeMask))) }
    // Grain Burst rests at a fine 8% grain, and the measurement averages 12 pixels, so grain counts for less.
    const grain = beat.id === 'grain-burst'
    if (beat.effectId === 'blob-tracking') {
      const most = (from: number, to: number) => Math.max(...Array.from({ length: to - from }, (_, j) => drawn(rows, from + j)))
      const seen: [number, number, number] = [most(0, hit), most(hit, hit + 6), drawn(rows, plain.length - 1)]
      results[beat.name]!.drawn = seen
      if (seen[0] > 0 || seen[1] < 4 || seen[2] > 0) reasons.push(`${beat.name} drew at ${seen.join(', ')} places before, on and after the hit`)
      continue
    }
    if (before > 0.012) reasons.push(`${beat.name} changes the picture before the hit (${before})`)
    if (grain ? onHit < before * 3 : onHit < 0.03) reasons.push(`${beat.name} hardly shows on the hit (${onHit})`)
  }
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, hit, results }
}
