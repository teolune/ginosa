// RGB Split: each colour channel read from its own place along a line. Mirrors reference.ts.
fn splitTap(px: vec2f, d: vec2f, side: f32) -> vec4f {
  let smear = clamp(params.smear / 100.0, 0.0, 1.0);
  if (smear <= 0.0) { return mirrorAt(px + d * side); }
  var sum = vec4f(0.0);
  for (var k = 0; k < 8; k++) { sum += mirrorFast(px + d * (side + smear * (f32(k) / 7.0 - 0.5) * 2.0)); }
  return sum / 8.0;
}

fn effect(px: vec2f) -> vec4f {
  let size = imageSize();
  let reach = max(params.amount, 0.0) / 100.0 * size.y;
  if (reach < 0.01) { return inputNearest(px); }
  var d = vec2f(cos(radians(params.angle)), sin(radians(params.angle))) * reach;
  if (u32(params.style + 0.5) == 1u) { d = (px - size * 0.5) / length(size * 0.5) * reach; }
  var sides = vec3f(-1.0, 0.0, 1.0);
  let colours = u32(params.colours + 0.5);
  if (colours == 1u) { sides = vec3f(-1.0, 1.0, 1.0); }
  if (colours == 2u) { sides = vec3f(1.0, -1.0, 1.0); }
  let r = splitTap(px, d, sides.x);
  let g = splitTap(px, d, sides.y);
  let b = splitTap(px, d, sides.z);
  let a = max(r.a, max(g.a, b.a));
  return straight(vec4f(r.r, g.g, b.b, a));
}
