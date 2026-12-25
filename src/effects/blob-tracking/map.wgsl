// Blob Tracking pass 3: the scores, softened; and underneath, each tile's best cell (its score, x and y), as long
// as it's a peak: with nothing better half a box or a box away. (On the slope of something, a box would slide off onto it.)
fn soft(p: vec2i) -> f32 {
  var sum = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) { sum += f32((2 - abs(x)) * (2 - abs(y))) / 16.0 * prepassLoad(p + vec2i(x, y)).x; }
  }
  return sum;
}
fn prepass(texel: vec2i) -> vec4f {
  let grid = prepassSize();
  if (texel.y < grid.y) { return vec4f(soft(texel), 0.0, 0.0, 0.0); }
  let tile = vec2i(texel.x, texel.y - grid.y);
  var best = vec4f(-1.0, 0.0, 0.0, 0.0);
  for (var y = 0; y < 6; y++) {
    for (var x = 0; x < 6; x++) {
      let p = tile * 6 + vec2i(x, y);
      if (p.x >= grid.x || p.y >= grid.y) { continue; }
      let s = soft(p);
      if (s > best.x + 1e-4) { best = vec4f(s, f32(p.x), f32(p.y), 0.0); }
    }
  }
  let r = max(params.size / 200.0 * f32(grid.y), 0.75);
  for (var i = 0; i < 16; i++) {
    let turn = f32(i % 8) * 0.785398163;
    let away = select(0.6, 1.2, i >= 8) * r;
    let q = vec2i(floor(best.yz + 0.5 + vec2f(cos(turn), sin(turn)) * away));
    if (soft(clamp(q, vec2i(0), grid - 1)) > best.x + 0.03) { return vec4f(-1.0, best.yz, 0.0); }
  }
  return best;
}
