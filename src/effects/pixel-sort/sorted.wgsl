// Pixel Sort pass 3: the colour whose brightness comes at this place when the streak is put in order. The
// brightness is found by halving (how many are no brighter than this?), then the colours nearest to it are averaged.
fn prepass(texel: vec2i) -> vec4f {
  let run = prepassLoad(texel);
  let n = i32(run.y + 0.5);
  if (n == 0) { return vec4f(0.0); }
  let into = i32(run.x + 0.5);
  let start = texel.y - into;
  let way = u32(params.direction + 0.5);
  let rank = select(into, n - 1 - into, way == 1u || way == 3u);
  var lo = 0.0;
  var hi = 1.0;
  for (var step = 0; step < 8; step++) {
    let mid = (lo + hi) * 0.5;
    var count = 0;
    for (var i = 0; i < n; i++) { if (sortLuma(firstPassLoad(vec2i(texel.x, start + i))) <= mid) { count++; } }
    if (count > rank) { hi = mid; } else { lo = mid; }
  }
  var sum = vec3f(0.0);
  var weights = 0.0;
  for (var i = 0; i < n; i++) {
    let c = firstPassLoad(vec2i(texel.x, start + i));
    let d = sortLuma(c) - hi;
    let w = 1e-9 / ((d * d + 1e-5) * (d * d + 1e-5));
    sum += w * c.rgb;
    weights += w;
  }
  return vec4f(sum / weights, 1.0);
}
