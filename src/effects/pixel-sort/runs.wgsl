// Pixel Sort pass 2: the streak each place is in: how far into it, and how long it is (0: not sorted).
// Streaks are unbroken stretches between Darkest and Brightest, cut to Streak Length (each strip its own, by Ragged).
fn prepass(texel: vec2i) -> vec4f {
  if (!sortPicked(sortLuma(prepassLoad(texel)))) { return vec4f(0.0); }
  let cells = passSize().y;
  let full = params.streak / 100.0 * f32(sortAlong()) / f32(sortFactor(cells));
  let u = bitcast<u32>(texel.x);
  let chunk = max(1, i32(floor(full * (1.0 - 0.8 * params.ragged / 100.0 * uniform01(hash4(u, 0u, 0u, 21u))) + 0.5)));
  let offset = i32(floor(uniform01(hash4(u, 1u, 0u, 21u)) * f32(chunk)));
  let first = max(((texel.y + offset) / chunk) * chunk - offset, 0);
  let end = min(((texel.y + offset) / chunk + 1) * chunk - offset, cells);
  var a = texel.y;
  while (a > first && sortPicked(sortLuma(prepassLoad(vec2i(texel.x, a - 1))))) { a--; }
  var b = texel.y + 1;
  while (b < end && sortPicked(sortLuma(prepassLoad(vec2i(texel.x, b))))) { b++; }
  return vec4f(f32(texel.y - a), f32(b - a), 0.0, 0.0);
}
