// Blob Tracking: the boxes, their labels and lines drawn over the picture, and what shows inside and outside them.
// Mirrors reference.ts.
fn blobUnit() -> f32 { return min(imageSize().x, imageSize().y); }

fn edge(d: f32, thick: f32) -> f32 { return clamp(thick * 0.5 + 0.5 - abs(d), 0.0, 1.0); }

// A box's mark, `p` pixels from its centre.
fn mark(p: vec2f, h: vec2f, thick: f32) -> f32 {
  let shape = u32(params.shape + 0.5);
  let q = abs(p) - h;
  let small = min(h.x, h.y);
  let arm = 0.35 * small;
  let inCross = clamp(arm + 0.5 - max(abs(p.x), abs(p.y)), 0.0, 1.0);
  let cross = max(edge(p.x, thick), edge(p.y, thick)) * inCross;
  if (shape == 1u) { return edge(max(q.x, q.y), thick) * step(-0.55 * small, min(q.x, q.y)); }
  if (shape == 2u) { return cross; }
  if (shape == 3u) { return edge(length(p) - small, thick); }
  if (shape == 4u) { return max(edge(max(q.x, q.y), thick), cross); }
  if (shape == 5u) { return 0.0; }
  return edge(max(q.x, q.y), thick);
}

fn digit(value: i32, place: i32) -> i32 {
  var v = value;
  for (var i = 0; i < place; i++) { v = v / 10; }
  return v % 10;
}

// "#007" (kind 0) or "x0412 y0873" (kind 1), with its top left at `corner`.
fn label(px: vec2f, corner: vec2f, bead: f32, kind: i32, a: i32, b: i32) -> bool {
  let d = vec2i(floor((px - floor(corner)) / bead));
  if (d.x < 0 || d.y < 0 || d.y > 6) { return false; }
  let n = d.x / 6;
  let x = d.x % 6;
  if (x == 5 || n > select(3, 10, kind == 1)) { return false; }
  var letter = 10;
  if (kind == 0) { if (n > 0) { letter = digit(a, 3 - n); } }
  else if (n == 0) { letter = 11; }
  else if (n == 5) { return false; }
  else if (n == 6) { letter = 12; }
  else if (n < 5) { letter = digit(a, 4 - n); }
  else { letter = digit(b, 10 - n); }
  return blobDot(letter, x, d.y);
}

// A label moved so none of it is off the picture.
fn labelIn(corner: vec2f, wide: f32, bead: f32) -> vec2f {
  let size = imageSize();
  return clamp(corner, vec2f(2.0 * bead), max(size - vec2f(wide + 2.0 * bead, 9.0 * bead), vec2f(2.0 * bead)));
}

fn dot2(a: vec2f, b: vec2f) -> f32 { return a.x * b.x + a.y * b.y; }

fn grey(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))); }

fn effect(px: vec2f) -> vec4f {
  let source = inputNearest(px);
  let amount = clamp(params.amount / 100.0, 0.0, 1.0);
  if (amount <= 0.0) { return source; }
  let size = imageSize();
  let unit = blobUnit();
  let thick = max(params.thickness * unit / 1080.0, 1.0);
  let bead = max(1.0, floor(params.text / 100.0 * unit / 7.0 + 0.5));
  let labels = u32(params.labels + 0.5);

  var ink = 0.0;
  var lines = 0.0;
  var within = -1;
  var centre = vec2f(0.0);
  var half = vec2f(1.0);
  for (var k = BLOB_SLOTS - 1; k >= 0; k--) {
    let info = prepassLoad(vec2i(k, 1));
    if (info.z <= 0.0) { continue; }
    let place = prepassLoad(vec2i(k, 0));
    let at = (place.xy + 0.5) * size;
    let h = place.zw * size.y;
    let p = px - at;
    if (all(abs(p) < h)) { within = k; centre = at; half = h; }
    // It closes in on its target over its first five frames.
    let far = 1.0 - min(info.y / 5.0, 1.0);
    ink = max(ink, mark(p, h * (1.0 + 0.8 * far * far), thick) * (1.0 - 0.6 * far));
    if (labels == 1u || labels == 3u) {
      var corner = at + vec2f(-h.x, -h.y - 10.0 * bead);
      if (corner.y < 0.0) { corner.y = at.y - h.y + 3.0 * bead; corner.x += 3.0 * bead; }
      corner = labelIn(corner, 23.0 * bead, bead);
      if (label(px, corner, bead, 0, i32(info.x + 1.5), 0)) { ink = 1.0; }
    }
    if (labels >= 2u) {
      var corner = at + vec2f(-h.x, h.y + 3.0 * bead);
      if (corner.y + 7.0 * bead > size.y) { corner.y = at.y + h.y - 10.0 * bead; corner.x += 3.0 * bead; }
      corner = labelIn(corner, 65.0 * bead, bead);
      let shown = vec2i(floor(at / frame.pixelScale));
      if (label(px, corner, bead, 1, shown.x, shown.y)) { ink = 1.0; }
    }
    let links = prepassLoad(vec2i(k, 2));
    for (var n = 0; n < 3; n++) {
      let other = i32(links[n] + 0.5) - 1;
      if (other < 0) { continue; }
      let to = (prepassLoad(vec2i(other, 0)).xy + 0.5) * size - at;
      let t = clamp(dot2(p, to) / max(dot2(to, to), 1e-3), 0.0, 1.0);
      lines = max(lines, edge(length(p - to * t), thick * 0.8) * 0.75);
    }
  }
  if (within < 0) { ink = max(ink, lines); }

  var c = source.rgb;
  var alpha = source.a;
  let inside = u32(params.inside + 0.5);
  let outside = u32(params.outside + 0.5);
  let colours = array<vec3f, 7>(vec3f(0.97), vec3f(0.0), vec3f(1.0, 0.16, 0.12), vec3f(0.72, 1.0, 0.1), vec3f(1.0, 0.82, 0.1), vec3f(0.73, 0.57, 0.98), vec3f(0.0));
  let which = min(u32(params.colour + 0.5), 6u);
  if (within >= 0) {
    let p = px - centre;
    if (inside == 1u) { c = 1.0 - c; }
    if (inside == 2u) { c = grey(c); }
    if (inside == 3u) {
      let cell = max(min(half.x, half.y) / 3.0, 2.0);
      let q = centre + (floor(p / cell) + 0.5) * cell;
      c = (inputAt(q + vec2f(-0.25, -0.25) * cell).rgb + inputAt(q + vec2f(0.25, -0.25) * cell).rgb + inputAt(q + vec2f(-0.25, 0.25) * cell).rgb + inputAt(q + vec2f(0.25, 0.25) * cell).rgb) * 0.25;
    }
    if (inside == 4u) { c = inputAt(centre + p / max(params.zoom / 100.0, 1.0)).rgb; }
    if (inside == 5u) { c = select(colours[which], 1.0 - c, which == 6u); }
  } else {
    if (outside == 1u) { c = vec3f(0.0); }
    if (outside == 2u) { c = grey(c); }
    if (outside == 3u) { alpha = alpha * (1.0 - amount); }
  }
  if (outside != 3u || within >= 0) { c = mix(source.rgb, c, amount); }
  let drawn = ink * amount;
  let pen = select(colours[which], 1.0 - c, which == 6u);
  let a = drawn + alpha * (1.0 - drawn);
  if (a <= 1e-5) { return vec4f(0.0); }
  return vec4f((pen * drawn + c * alpha * (1.0 - drawn)) / a, a);
}
