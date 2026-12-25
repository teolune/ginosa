// Blob Tracking pass 4 (kept): every slot moved on by a frame. Places and sizes are in cells here.
fn mapGrid() -> vec2f { return vec2f(firstPassSize()); }
fn mapAt(p: vec2f) -> f32 {
  let top = firstPassSize() - 1;
  let f = clamp(p, vec2f(0.5), vec2f(top) + 0.5) - 0.5;
  let i = vec2i(floor(f));
  let j = min(i + 1, top);
  let t = f - floor(f);
  return mix(mix(prepassLoad(i).x, prepassLoad(vec2i(j.x, i.y)).x, t.x), mix(prepassLoad(vec2i(i.x, j.y)).x, prepassLoad(j).x, t.x), t.y);
}
fn needed() -> f32 { return mix(0.75, 0.08, clamp(params.sensitivity / 100.0, 0.0, 1.0)); }
fn reach() -> f32 { return max(params.size / 200.0 * mapGrid().y, 0.75); }
fn nextNumber() -> f32 { return keptLoad(1u, vec2i(0, 2)).y; }
fn newTargets() -> bool { return params.retarget > 50.0 && keptLoad(1u, vec2i(0, 2)).x <= 50.0 && hasPrevious(); }

fn before(k: i32) -> Blob {
  let a = keptLoad(1u, vec2i(k, 0));
  let b = keptLoad(1u, vec2i(k, 1));
  return Blob((a.xy + 0.5) * mapGrid(), a.zw * mapGrid().y, b.x, b.y, b.z, b.w);
}
// A slot that may look for a new target.
fn free(k: i32) -> bool { return k < blobCount() && !held(k) && (newTargets() || keptLoad(1u, vec2i(k, 1)).w <= 0.0); }
fn held(k: i32) -> bool { return k < blobCount() && !newTargets() && keptLoad(1u, vec2i(k, 1)).z > 0.0; }

// A box follows its target: it slides to the middle of what scores around it, three times over.
fn follow(k: i32) -> Blob {
  var b = before(k);
  let r = reach();
  let cut = needed() * 0.5;
  var at = b.at;
  var spread = vec2f(0.0);
  var strength = 0.0;
  for (var turn = 0; turn < 3; turn++) {
    var w0 = 0.0;
    var w1 = vec2f(0.0);
    var w2 = vec2f(0.0);
    var s1 = 0.0;
    for (var j = -7; j <= 7; j++) {
      for (var i = -7; i <= 7; i++) {
        let d = vec2f(f32(i), f32(j)) / 7.0 * 1.5 * r;
        let s = mapAt(at + d);
        let over = max(s - cut, 0.0);
        let w = over * over * exp(-dot(d, d) / (r * r));
        w0 += w;
        w1 += w * d;
        w2 += w * d * d;
        s1 += w * s;
      }
    }
    if (w0 < 1e-7) { strength = 0.0; break; }
    let mean = w1 / w0;
    at = clamp(at + mean, vec2f(0.0), mapGrid());
    spread = sqrt(max(w2 / w0 - mean * mean, vec2f(0.0)));
    strength = s1 / w0;
  }
  b.age += 1.0;
  if (strength <= 0.0) {
    b.lost += 1.0;
    if (b.lost > 4.0) { b.strength = 0.0; b.lost = 0.0; }
    return b;
  }
  b.lost = 0.0;
  b.strength = max(strength, 0.01);
  // Steadied when it hardly moves; free to run when it does.
  let steady = clamp(params.steady / 100.0, 0.0, 1.0);
  let moved = length(at - b.at) / (0.35 * r);
  b.at = mix(at, b.at, steady * 0.9 * exp(-moved * moved));
  b.half = mix(clamp(spread * 1.7, vec2f(0.45 * r), vec2f(1.5 * r)), b.half, 0.4 + 0.5 * steady);
  if (params.life >= 1.0 && b.age > params.life * (0.5 + uniform01(hash4(u32(b.id + 0.5), 3u, 0u, 31u)))) { b.strength = 0.0; }
  // Two on one target: the later slot lets go, and rests a while.
  for (var j = 0; j < k; j++) { if (held(j) && distance(before(j).at, before(k).at) < 0.8 * r) { b.strength = 0.0; b.lost = 15.0; } }
  return b;
}

struct Found { at: vec2f, count: i32 };
// The `order`th new target: the best tiles that aren't near a box or one another, with some chance in it.
fn find(order: i32) -> Found {
  let r = reach();
  let grid = firstPassSize();
  let tiles = vec2i(grid.x + 5, grid.y + 5) / 6;
  let salt = u32(nextNumber() + 0.5);
  let luck = select(0.4, 0.85, newTargets());
  let least = needed();
  var places: array<vec3f, 220>;
  let n = min(tiles.x * tiles.y, 220);
  for (var t = 0; t < n; t++) {
    let best = prepassLoad(vec2i(t % tiles.x, grid.y + t / tiles.x));
    var value = 0.0;
    if (best.x >= least) { value = best.x * (1.0 - luck + luck * uniform01(hash4(u32(t), salt, 1u, 31u))); }
    let at = best.yz + 0.5;
    for (var j = 0; j < BLOB_SLOTS; j++) { if (held(j) && distance(before(j).at, at) < 1.7 * r) { value = 0.0; } }
    places[t] = vec3f(at, value);
  }
  var out = Found(vec2f(0.0), 0);
  for (var turn = 0; turn <= order; turn++) {
    var pick = -1;
    var value = 0.0;
    for (var t = 0; t < n; t++) { if (places[t].z > value) { value = places[t].z; pick = t; } }
    if (pick < 0) { return out; }
    out.at = places[pick].xy;
    out.count++;
    for (var t = 0; t < n; t++) { if (distance(places[t].xy, out.at) < 1.7 * r) { places[t].z = 0.0; } }
  }
  return out;
}

fn prepass(texel: vec2i) -> vec4f {
  if (texel.y == 2) {
    if (texel.x > 0) { return vec4f(0.0); }
    var empty = 0;
    for (var j = 0; j < blobCount(); j++) { if (free(j)) { empty++; } }
    var number = nextNumber();
    if (empty > 0) { number += f32(find(empty - 1).count); }
    return vec4f(params.retarget, number % 999.0, 0.0, 0.0);
  }
  let k = texel.x;
  var b = Blob(vec2f(0.0), vec2f(0.0), 0.0, 0.0, 0.0, 0.0);
  if (held(k)) { b = follow(k); }
  else if (k < blobCount() && !free(k)) { b.lost = keptLoad(1u, vec2i(k, 1)).w - 1.0; }
  else if (k < blobCount()) {
    var order = 0;
    for (var j = 0; j < k; j++) { if (free(j)) { order++; } }
    let found = find(order);
    if (found.count == order + 1) { b = Blob(found.at, vec2f(reach() * 0.8), (nextNumber() + f32(order)) % 999.0, 0.0, 1.0, 0.0); }
  }
  if (texel.y == 0) { return vec4f(b.at / mapGrid() - 0.5, b.half / mapGrid().y); }
  return vec4f(b.id, min(b.age, 2000.0), b.strength, b.lost);
}
