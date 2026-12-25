import { toOklab, toLinear } from '../../engine/effects/colour-spaces'
import { bilinear, clamp, hash4, loader, num, smoothstep, uniform01, type Params, type RefImage, type Reference, type Rgba } from '../shared/reference'
import { dotOn, HASH, LETTER_X, LETTER_Y } from './font'
import { blobGrid, blobTiles, SLOTS, TILE } from './size'

/** One box: its place and half size in cells of the map. `strength` 0: the slot is empty. */
export interface BlobSlot {
  x: number
  y: number
  hx: number
  hy: number
  id: number
  age: number
  strength: number
  lost: number
}
export interface BlobState {
  luma: Float32Array
  moved: Float32Array
  slots: BlobSlot[]
  retarget: number
  next: number
}
const EMPTY: BlobSlot = { x: 0, y: 0, hx: 0, hy: 0, id: 0, age: 0, strength: 0, lost: 0 }

/** One frame of tracking (the five passes), from the frame before's state (null on the first). */
export function blobTrack(image: RefImage, before: BlobState | null, p: Params): BlobState {
  const { width: W, height: H } = image
  const g = blobGrid(image)
  const [gw, gh] = [g.width, g.height]
  const load = loader(image)
  const n = gw * gh
  const luma = new Float32Array(n)
  const moved = new Float32Array(n)
  const a = new Float32Array(n)
  const b = new Float32Array(n)
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      const rgb = [0, 0, 0]
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          const c = bilinear(load, ((x + (i + 0.5) / 8) * W) / gw, ((y + (j + 0.5) / 8) * H) / gh)
          for (let k = 0; k < 3; k++) rgb[k]! += (c[k]! * c[3]) / 64
        }
      const o = y * gw + x
      luma[o] = 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!
      if (before) moved[o] = Math.max(before.moved[o]! * 0.6, clamp((Math.abs(luma[o]! - before.luma[o]!) - 0.012) * 7, 0, 1))
      const lab = toOklab(toLinear(rgb))
      a[o] = lab[1]
      b[o] = lab[2]
    }
  const at = (from: Float32Array, x: number, y: number) => from[clamp(y, 0, gh - 1) * gw + clamp(x, 0, gw - 1)]!
  const hue = (num(p, 'hue') * Math.PI) / 180
  const score = new Float32Array(n)
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      const o = y * gw + x
      let around = 0
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) around += at(luma, x + i * 3, y + j * 3) / 8
      const over = luma[o]! - around
      const [c, s] = [Math.cos(hue), Math.sin(hue)]
      score[o] =
        p['follow'] === 'movement'
          ? moved[o]!
          : p['follow'] === 'colour'
            ? clamp((a[o]! * c + b[o]! * s) * 6 - Math.abs(a[o]! * s - b[o]! * c) * 4, 0, 1)
            : p['follow'] === 'bright'
              ? smoothstep(0.35, 0.95, luma[o]!) * (0.3 + 0.7 * clamp(over * 4, 0, 1))
              : p['follow'] === 'dark'
                ? smoothstep(0.35, 0.95, 1 - luma[o]!) * (0.3 + 0.7 * clamp(-over * 4, 0, 1))
                : clamp(clamp(Math.abs(over) * 3.2, 0, 1) * 0.8 + moved[o]! * 0.4, 0, 1)
    }
  const map = new Float32Array(n)
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) map[y * gw + x]! += (((2 - Math.abs(i)) * (2 - Math.abs(j))) / 16) * at(score, x + i, y + j)
  const mapAt = (x: number, y: number) => {
    const fx = clamp(x, 0.5, gw - 0.5) - 0.5
    const fy = clamp(y, 0.5, gh - 0.5) - 0.5
    const [i, j] = [Math.floor(fx), Math.floor(fy)]
    const [tx, ty] = [fx - i, fy - j]
    return (at(map, i, j) * (1 - tx) + at(map, i + 1, j) * tx) * (1 - ty) + (at(map, i, j + 1) * (1 - tx) + at(map, i + 1, j + 1) * tx) * ty
  }

  // ---- The slots.
  const count = clamp(Math.floor(num(p, 'count') + 0.5), 0, SLOTS)
  const needed = 0.75 + (0.08 - 0.75) * clamp(num(p, 'sensitivity') / 100, 0, 1)
  const r = Math.max((num(p, 'size') / 200) * gh, 0.75)
  const fresh = before !== null && num(p, 'retarget') > 50 && before.retarget <= 50
  const old = before?.slots ?? Array.from({ length: SLOTS }, () => EMPTY)
  const held = old.map((s, k) => k < count && !fresh && s.strength > 0)
  const next = before?.next ?? 0
  /** Slots that may look for a new target (one that doubled up rests first). */
  const free = old.map((s, k) => k < count && !held[k] && (fresh || s.lost <= 0))
  const steady = clamp(num(p, 'steady') / 100, 0, 1)

  const follow = (k: number): BlobSlot => {
    const s = { ...old[k]! }
    const cut = needed * 0.5
    let [x, y] = [s.x, s.y]
    let [sx, sy, strength] = [0, 0, 0]
    for (let turn = 0; turn < 3; turn++) {
      let [w0, wx, wy, wxx, wyy, ws] = [0, 0, 0, 0, 0, 0]
      for (let j = -7; j <= 7; j++)
        for (let i = -7; i <= 7; i++) {
          const dx = (i / 7) * 1.5 * r
          const dy = (j / 7) * 1.5 * r
          const v = mapAt(x + dx, y + dy)
          const w = Math.max(v - cut, 0) ** 2 * Math.exp(-(dx * dx + dy * dy) / (r * r))
          w0 += w
          wx += w * dx
          wy += w * dy
          wxx += w * dx * dx
          wyy += w * dy * dy
          ws += w * v
        }
      if (w0 < 1e-7) {
        strength = 0
        break
      }
      const [mx, my] = [wx / w0, wy / w0]
      x = clamp(x + mx, 0, gw)
      y = clamp(y + my, 0, gh)
      sx = Math.sqrt(Math.max(wxx / w0 - mx * mx, 0))
      sy = Math.sqrt(Math.max(wyy / w0 - my * my, 0))
      strength = ws / w0
    }
    s.age++
    if (strength <= 0) {
      s.lost++
      if (s.lost > 4) Object.assign(s, { strength: 0, lost: 0 })
      return s
    }
    s.lost = 0
    s.strength = Math.max(strength, 0.01)
    const far = Math.hypot(x - s.x, y - s.y) / (0.35 * r)
    const keep = steady * 0.9 * Math.exp(-far * far)
    s.x = x + (s.x - x) * keep
    s.y = y + (s.y - y) * keep
    const hold = 0.4 + 0.5 * steady
    const fit = (v: number) => clamp(v * 1.7, 0.45 * r, 1.5 * r)
    s.hx = fit(sx) + (s.hx - fit(sx)) * hold
    s.hy = fit(sy) + (s.hy - fit(sy)) * hold
    if (num(p, 'life') >= 1 && s.age > num(p, 'life') * (0.5 + uniform01(hash4(s.id, 3, 0, 31)))) s.strength = 0
    for (let j = 0; j < k; j++) if (held[j] && Math.hypot(old[j]!.x - old[k]!.x, old[j]!.y - old[k]!.y) < 0.8 * r) Object.assign(s, { strength: 0, lost: 15 })
    return s
  }

  // New targets: the best cell of each tile, the best first, none near a box or one another.
  const t = blobTiles(g)
  const luck = fresh ? 0.85 : 0.4
  const places = Array.from({ length: t.width * t.height }, (_, i) => {
    let best = { s: -1, x: 0, y: 0 }
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const [cx, cy] = [(i % t.width) * TILE + x, Math.floor(i / t.width) * TILE + y]
        if (cx < gw && cy < gh && map[cy * gw + cx]! > best.s + 1e-4) best = { s: map[cy * gw + cx]!, x: cx, y: cy }
      }
    for (let k = 0; k < 16; k++) {
      const turn = ((k % 8) * Math.PI) / 4
      const away = (k >= 8 ? 1.2 : 0.6) * r
      if (at(map, Math.floor(best.x + 0.5 + Math.cos(turn) * away), Math.floor(best.y + 0.5 + Math.sin(turn) * away)) > best.s + 0.03) return { x: best.x + 0.5, y: best.y + 0.5, value: 0 }
    }
    let value = best.s >= needed ? best.s * (1 - luck + luck * uniform01(hash4(i, next, 1, 31))) : 0
    old.forEach((s, j) => held[j] && Math.hypot(s.x - best.x - 0.5, s.y - best.y - 0.5) < 1.7 * r && (value = 0))
    return { x: best.x + 0.5, y: best.y + 0.5, value }
  })
  let born = 0
  const slots = old.map((_, k): BlobSlot => {
    if (held[k]) return follow(k)
    if (k >= count) return EMPTY
    if (!free[k]) return { ...EMPTY, lost: old[k]!.lost - 1 }
    const pick = places.reduce((x, y) => (y.value > x.value ? y : x))
    if (!(pick.value > 0)) return EMPTY
    const s = { x: pick.x, y: pick.y, hx: r * 0.8, hy: r * 0.8, id: (next + born++) % 999, age: 0, strength: 1, lost: 0 }
    for (const q of places) if (Math.hypot(q.x - s.x, q.y - s.y) < 1.7 * r) q.value = 0
    return s
  })
  return { luma, moved, slots, retarget: num(p, 'retarget'), next: (next + born) % 999 }
}

const INKS: Record<string, [number, number, number]> = { white: [0.97, 0.97, 0.97], black: [0, 0, 0], red: [1, 0.16, 0.12], acid: [0.72, 1, 0.1], yellow: [1, 0.82, 0.1], violet: [0.73, 0.57, 0.98] }

/** The picture with the boxes drawn (shader.wgsl). */
export function blobDraw(image: RefImage, state: BlobState, p: Params, pixelScale = 1): Reference {
  const { width: W, height: H } = image
  const load = loader(image)
  const amount = clamp(num(p, 'amount') / 100, 0, 1)
  if (amount <= 0) return load
  const g = blobGrid(image)
  const unit = Math.min(W, H)
  const thick = Math.max((num(p, 'thickness') * unit) / 1080, 1)
  const bead = Math.max(1, Math.floor(((num(p, 'text') / 100) * unit) / 7 + 0.5))
  const edge = (d: number, t: number) => clamp(t / 2 + 0.5 - Math.abs(d), 0, 1)
  const on = state.slots.map((s, k) => ({ k, id: s.id, age: s.age, live: s.strength > 0, x: (s.x / g.width) * W, y: (s.y / g.height) * H, hx: (s.hx / g.height) * H, hy: (s.hy / g.height) * H }))
  const live = on.filter((s) => s.live)
  const links = live.flatMap((s) => {
    const others = live.filter((o) => o !== s)
    if (p['lines'] === 'chain') return others.filter((o) => o.id > s.id).sort((q, o) => q.id - o.id).slice(0, 1).map((o) => [s, o] as const)
    if (p['lines'] !== 'nearest' && p['lines'] !== 'web') return []
    return others.sort((q, o) => Math.hypot(q.x - s.x, q.y - s.y) - Math.hypot(o.x - s.x, o.y - s.y)).slice(0, p['lines'] === 'web' ? 3 : 2).map((o) => [s, o] as const)
  })
  const mark = (dx: number, dy: number, hx: number, hy: number) => {
    const [qx, qy] = [Math.abs(dx) - hx, Math.abs(dy) - hy]
    const small = Math.min(hx, hy)
    const cross = Math.max(edge(dx, thick), edge(dy, thick)) * clamp(0.35 * small + 0.5 - Math.max(Math.abs(dx), Math.abs(dy)), 0, 1)
    const box = edge(Math.max(qx, qy), thick)
    switch (p['shape']) {
      case 'corners': return Math.min(qx, qy) >= -0.55 * small ? box : 0
      case 'cross': return cross
      case 'circle': return edge(Math.hypot(dx, dy) - small, thick)
      case 'boxcross': return Math.max(box, cross)
      case 'none': return 0
      default: return box
    }
  }
  const written = (px: number, py: number, fromX: number, fromY: number, letters: number[]) => {
    const [dx, dy] = [Math.floor((px - Math.floor(fromX)) / bead), Math.floor((py - Math.floor(fromY)) / bead)]
    if (dx < 0 || dy < 0 || dy > 6 || dx % 6 === 5) return false
    const letter = letters[Math.floor(dx / 6)]
    return letter !== undefined && letter >= 0 && dotOn(letter, dx % 6, dy)
  }
  /** A label moved so none of it is off the picture. */
  const inside = (x: number, y: number, wide: number): [number, number] => [clamp(x, 2 * bead, Math.max(W - (wide + 2) * bead, 2 * bead)), clamp(y, 2 * bead, Math.max(H - 9 * bead, 2 * bead))]
  const digits = (v: number, places: number) => Array.from({ length: places }, (_, i) => Math.floor(v / 10 ** (places - 1 - i)) % 10)
  const grey = (c: readonly number[]): [number, number, number] => {
    const v = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
    return [v, v, v]
  }
  return (ix, iy) => {
    const source = load(ix, iy)
    const [px, py] = [ix + 0.5, iy + 0.5]
    let ink = 0
    let within: (typeof on)[number] | null = null
    for (const s of [...live].reverse()) {
      const [dx, dy] = [px - s.x, py - s.y]
      if (Math.abs(dx) < s.hx && Math.abs(dy) < s.hy) within = s
      const far = 1 - Math.min(s.age / 5, 1)
      const grow = 1 + 0.8 * far * far
      ink = Math.max(ink, mark(dx, dy, s.hx * grow, s.hy * grow) * (1 - 0.6 * far))
      if (p['labels'] === 'id' || p['labels'] === 'both') {
        const above = s.y - s.hy - 10 * bead
        if (written(px, py, ...inside(s.x - s.hx + (above < 0 ? 3 * bead : 0), above < 0 ? s.y - s.hy + 3 * bead : above, 23), [HASH, ...digits(s.id + 1, 3)])) ink = 1
      }
      if (p['labels'] === 'position' || p['labels'] === 'both') {
        const below = s.y + s.hy + 3 * bead
        const over = below + 7 * bead > H
        if (written(px, py, ...inside(s.x - s.hx + (over ? 3 * bead : 0), over ? s.y + s.hy - 10 * bead : below, 65), [LETTER_X, ...digits(Math.floor(s.x / pixelScale), 4), -1, LETTER_Y, ...digits(Math.floor(s.y / pixelScale), 4)])) ink = 1
      }
    }
    if (!within)
      for (const [s, o] of links) {
        const [tx, ty] = [o.x - s.x, o.y - s.y]
        const t = clamp(((px - s.x) * tx + (py - s.y) * ty) / Math.max(tx * tx + ty * ty, 1e-3), 0, 1)
        ink = Math.max(ink, edge(Math.hypot(px - s.x - tx * t, py - s.y - ty * t), thick * 0.8) * 0.75)
      }
    let c: number[] = source.slice(0, 3)
    let alpha = source[3]
    const pen = (v: number, k: number) => (p['colour'] === 'negative' ? 1 - v : INKS[String(p['colour'])]![k]!)
    if (within) {
      const s = within
      const [dx, dy] = [px - s.x, py - s.y]
      if (p['inside'] === 'negative') c = c.map((v) => 1 - v)
      if (p['inside'] === 'mono') c = grey(c)
      if (p['inside'] === 'pixels') {
        const cell = Math.max(Math.min(s.hx, s.hy) / 3, 2)
        const [qx, qy] = [s.x + (Math.floor(dx / cell) + 0.5) * cell, s.y + (Math.floor(dy / cell) + 0.5) * cell]
        const taps = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => bilinear(load, qx + (i! * cell) / 4, qy + (j! * cell) / 4))
        c = [0, 1, 2].map((k) => taps.reduce((sum, v) => sum + v[k]! / 4, 0))
      }
      if (p['inside'] === 'zoom') c = bilinear(load, s.x + dx / Math.max(num(p, 'zoom') / 100, 1), s.y + dy / Math.max(num(p, 'zoom') / 100, 1)).slice(0, 3)
      if (p['inside'] === 'solid') c = c.map(pen)
    } else {
      if (p['outside'] === 'black') c = [0, 0, 0]
      if (p['outside'] === 'mono') c = grey(c)
      if (p['outside'] === 'clear') alpha *= 1 - amount
    }
    if (p['outside'] !== 'clear' || within) c = c.map((v, k) => source[k]! + (v - source[k]!) * amount)
    const drawn = ink * amount
    const out = drawn + alpha * (1 - drawn)
    if (out <= 1e-5) return [0, 0, 0, 0]
    return [...c.map((v, k) => (pen(v, k) * drawn + v * alpha * (1 - drawn)) / out), out] as Rgba
  }
}
