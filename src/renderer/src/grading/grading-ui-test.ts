import { chromaOf, luma, vectorPlace, WAVE_HIGH, WAVE_LOW } from '@engine/scopes/scopes'
import { secondsToTicks, ticksToSeconds } from '@engine/time'
import { placeMedia } from '@engine/timeline/edits'
import { addEffect, setEffectValues } from '@engine/timeline/effect-edits'
import { hslOf } from '../../../effects/hsl-secondary/reference'
import { readPixels } from '../playback/colour-probe'
import { player } from '../playback/player'
import { scopesController } from '../scopes/scopes-controller'
import { projectController } from '../state/project-controller'
import { workspaceController } from '../state/workspace'
import { timelineController } from '../timeline/timeline-controller'
import { colourPicker } from './colour-picker'

/**
 * M16 through the app, on the patches clip (five flat colours across the picture):
 *  - the Colour Scopes window reads the picture: each patch at its luma on the waveform, on its
 *    place on the vectorscope, and in its histogram bin; it keeps reading while playing;
 *  - Colour Wheels: a drag on the Shadows wheel sets its hue and amount, the slider its luminance
 *    (each one undo step);
 *  - Hue Curves: a click on Hue vs Sat's graph adds a point there, with a level point either side;
 *  - HSL Secondary: Pick Colour, then a click on the third patch in the Program monitor, centres
 *    the key on its colour; White on Black shows that patch white and the others black.
 */

type Rgb = [number, number, number]
const s = secondsToTicks
const XS = [192, 576, 960, 1344, 1728]
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function gradingUiTest() {
  const reasons: string[] = []
  const project = projectController.project!
  const v1 = project.sequence.tracks.find((t) => t.kind === 'video')!.id
  const item = project.media.find((m) => m.name === 'patches_rec709')
  if (!item) throw new Error('patches_rec709 is missing (npm run test-media)')
  projectController.dispatch(placeMedia({ mediaId: item.id, sourceIn: 0, sourceOut: s(2), at: 0, videoTrackId: v1, audioTrackId: null, mode: 'overwrite' }))
  const clipId = projectController.project!.sequence.clips.find((c) => c.kind === 'video')!.id
  const clip = () => projectController.project!.sequence.clips.find((c) => c.id === clipId)!
  timelineController.setPlayhead(s(1))
  await player.settled()
  const under = (await readPixels(player.lastStill!, XS.map((x) => [x, 540] as [number, number]))) as Rgb[]

  // ---- The Colour Scopes window ----
  workspaceController.open('colour-scopes')
  for (let i = 0; i < 50 && !scopesController.results; i++) await wait(100)
  const results = scopesController.results
  if (!results) return { verdict: 'fail', reasons: ['the scopes read nothing'] }
  const { image } = results
  const col = (x: number) => Math.floor((x / 1920) * image.width)
  const [wave] = results.waveform
  const levelOf = (v: number) => Math.round(((v - WAVE_LOW) / (WAVE_HIGH - WAVE_LOW)) * (wave!.levels - 1))
  const peaks = XS.map((x) => {
    const c = col(x)
    let best = 0
    for (let l = 0; l < wave!.levels; l++) if (wave!.counts[c * wave!.levels + l]! > wave!.counts[c * wave!.levels + best]!) best = l
    return best
  })
  const wantPeaks = under.map((c) => levelOf(luma(...c)))
  if (!peaks.every((p, i) => Math.abs(p - wantPeaks[i]!) <= 1)) reasons.push(`waveform peaks at levels ${peaks.join(', ')}, the patches’ lumas are at ${wantPeaks.join(', ')}`)
  // The vectorscope: most of each patch's pixels within 2 cells of its place.
  const band = image.height * Math.round(image.width / 5)
  const vec = under.map((c) => {
    const [x, y] = vectorPlace(...chromaOf(...c), results.vectors.size)
    let n = 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) n += results.vectors.counts[(Math.round(y) + dy) * results.vectors.size + Math.round(x) + dx] ?? 0
    return Math.round((n / band) * 100) / 100
  })
  // The grey patches all fall in the middle, so the middle has them all; each colour its own place.
  if (!vec.every((v) => v >= 0.5)) reasons.push(`the vectorscope has ${vec.join(', ')} of each patch at its place`)
  const histo = under.map((c) => Math.round((results.histogram.luma[Math.round(luma(...c) * 255)]! / band) * 100) / 100)
  if (!histo.every((v) => v >= 0.3)) reasons.push(`the histogram has ${histo.join(', ')} of each patch in its luma’s bin`)
  // Reading while playing.
  const before = scopesController.updates
  timelineController.setPlayhead(0)
  await player.play(1, 0)
  await wait(1000)
  player.stop()
  const whilePlaying = scopesController.updates - before
  if (whilePlaying < 8) reasons.push(`the scopes read ${whilePlaying} pictures in a second of playing`)

  // ---- The effects in Effect Controls ----
  for (const id of ['colour-wheels', 'hue-curves', 'hsl-secondary']) projectController.dispatch(addEffect([clipId], id))
  const [wheelsId, curvesId, hslId] = clip().effects.map((e) => e.id) as [string, string, string]
  timelineController.select([clipId], 'replace')
  timelineController.setPlayhead(s(1))
  workspaceController.open('effect-controls')
  workspaceController.focus('effect-controls')
  await wait(800)
  const params = (id: string) => clip().effects.find((e) => e.id === id)!.params
  const pointer = async (el: Element, type: string, x: number, y: number) => {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 11, clientX: x, clientY: y }))
    await wait(50)
  }

  // Colour Wheels: the Shadows wheel, half way out to the right (90°, 50%); its slider a quarter down (+50).
  const disc = document.querySelector('.colour-wheel-disc')
  const slider = document.querySelector('.colour-wheel-luma')
  if (!disc || !slider) reasons.push('no colour wheel in Effect Controls')
  else {
    disc.scrollIntoView({ block: 'center' })
    await wait(100)
    const r = disc.getBoundingClientRect()
    await pointer(disc, 'pointerdown', r.left + r.width * 0.5 + r.width * 0.25, r.top + r.height * 0.5)
    await pointer(disc, 'pointermove', r.left + r.width * 0.5 + r.width * 0.25, r.top + r.height * 0.5 - 1)
    await pointer(disc, 'pointermove', r.left + r.width * 0.5 + r.width * 0.25, r.top + r.height * 0.5)
    await pointer(disc, 'pointerup', r.left + r.width * 0.5 + r.width * 0.25, r.top + r.height * 0.5)
    const lr = slider.getBoundingClientRect()
    await pointer(slider, 'pointerdown', lr.left + lr.width / 2, lr.top + lr.height * 0.25)
    await pointer(slider, 'pointerup', lr.left + lr.width / 2, lr.top + lr.height * 0.25)
    const p = params(wheelsId)
    const wheel = { hue: p['shadowsHue'], amount: p['shadowsAmount'], luma: p['shadowsLuma'] }
    if (!(Math.abs(Number(wheel.hue) - 90) <= 2 && Math.abs(Number(wheel.amount) - 50) <= 2 && Math.abs(Number(wheel.luma) - 50) <= 2)) reasons.push(`the Shadows wheel set ${JSON.stringify(wheel)}, not 90°, 50%, +50`)
    projectController.undo()
    const undone = params(wheelsId)
    if (!(Number(undone['shadowsLuma']) === 0 && Math.abs(Number(undone['shadowsAmount']) - 50) <= 2)) reasons.push(`one undo left ${JSON.stringify({ amount: undone['shadowsAmount'], luma: undone['shadowsLuma'] })}`)
  }

  // Hue Curves: a click on Hue vs Sat's graph at a quarter across, three quarters up.
  let curveValue = ''
  const graph = document.querySelector('svg[aria-label="Hue vs Sat curve"]')
  if (!graph) reasons.push('no Hue vs Sat graph')
  else {
    graph.scrollIntoView({ block: 'center' })
    await wait(100)
    const g = graph.getBoundingClientRect()
    const at = (f: number, size: number, from: number) => from + ((8 + f * 256) / 272) * size
    await pointer(graph, 'pointerdown', at(0.25, g.width, g.left), at(0.25, g.height, g.top))
    await pointer(graph, 'pointerup', at(0.25, g.width, g.left), at(0.25, g.height, g.top))
    // The point, with a level point either side (so it bends the curve only there).
    const value = String(params(curvesId)['hueSat'])
    const points = value.split(' ').map((p) => p.split(',').map(Number))
    const ok = points.length === 3 && Math.abs(points[1]![0]! - 0.25) < 0.01 && Math.abs(points[1]![1]! - 0.75) < 0.01 && Math.abs(points[0]![0]! - 0.15) < 0.01 && points[0]![1] === 0.5 && Math.abs(points[2]![0]! - 0.35) < 0.01 && points[2]![1] === 0.5
    if (!ok) reasons.push(`a click on Hue vs Sat made “${value}”`)
    curveValue = value
  }

  // HSL Secondary: Pick Colour, then a click on the third patch.
  const pickButton = [...document.querySelectorAll<HTMLButtonElement>('.pick-colour-row button')][0]
  pickButton?.click()
  await wait(200)
  const overlay = document.querySelector<HTMLElement>('.colour-pick-overlay')
  let picked: number | null = null
  if (!overlay) reasons.push('Pick Colour didn’t wait for a click on the Program monitor')
  else {
    const o = overlay.getBoundingClientRect()
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: o.left + o.width * 0.5, clientY: o.top + o.height * 0.5 }))
    for (let i = 0; i < 30 && colourPicker.target; i++) await wait(50)
    await wait(300)
    picked = Number(params(hslId)['hueCentre'])
    // The picture there has the wheels and the curve on it now: pick from what's shown.
    const shown = colourPicker.last
    const wantHue = shown ? hslOf(shown).hue : NaN
    if (!(Math.abs(picked - wantHue) <= 1)) reasons.push(`Pick Colour centred the key on ${picked}°; the colour clicked is at ${wantHue.toFixed(1)}°`)
  }
  // White on Black: the picked patch white, the others black.
  projectController.dispatch(setEffectValues(clipId, hslId, { params: { showMask: 'whiteBlack' } }))
  await player.settled()
  await wait(300)
  const mask = (await readPixels(player.lastStill!, XS.map((x) => [x, 540] as [number, number]))).map((c) => Math.round(c[0]! * 100) / 100)
  if (!(mask[2]! > 0.95 && mask.filter((_, i) => i !== 2).every((v) => v < 0.05))) reasons.push(`White on Black shows ${mask.join(', ')}`)
  projectController.dispatch(setEffectValues(clipId, hslId, { params: { showMask: 'off', saturation: 160, wheelHue: 120, wheelAmount: 40 } }))

  timelineController.setPlayhead(s(1))
  timelineController.zoomToFit()
  document.querySelector('.colour-wheel-disc')?.scrollIntoView({ block: 'start' })
  await wait(600)
  return { verdict: reasons.length ? 'fail' : 'pass', reasons, under, scopeImage: [image.width, image.height], waveformPeaks: peaks, wantPeaks, vectorscope: vec, histogram: histo, updatesWhilePlaying: whilePlaying, curve: curveValue, pickedHue: picked, mask, at: ticksToSeconds(timelineController.playhead) }
}
