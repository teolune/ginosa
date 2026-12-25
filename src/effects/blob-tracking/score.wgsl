// Blob Tracking pass 2: how good a target each cell is, 0–1, by what's being followed.
fn prepass(p: vec2i) -> vec4f {
  let c = prepassLoad(p);
  let follow = u32(params.follow + 0.5);
  if (follow == 1u) { return vec4f(c.y, 0.0, 0.0, 0.0); }
  if (follow == 4u) {
    let d = vec2f(cos(radians(params.hue)), sin(radians(params.hue)));
    return vec4f(clamp(dot(c.zw, d) * 6.0 - abs(c.z * d.y - c.w * d.x) * 4.0, 0.0, 1.0), 0.0, 0.0, 0.0);
  }
  var around = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) { if (x != 0 || y != 0) { around += prepassLoad(p + vec2i(x, y) * 3).x / 8.0; } }
  }
  let over = c.x - around;
  if (follow == 2u) { return vec4f(smoothstep(0.35, 0.95, c.x) * (0.3 + 0.7 * clamp(over * 4.0, 0.0, 1.0)), 0.0, 0.0, 0.0); }
  if (follow == 3u) { return vec4f(smoothstep(0.35, 0.95, 1.0 - c.x) * (0.3 + 0.7 * clamp(-over * 4.0, 0.0, 1.0)), 0.0, 0.0, 0.0); }
  return vec4f(clamp(clamp(abs(over) * 3.2, 0.0, 1.0) * 0.8 + c.y * 0.4, 0.0, 1.0), 0.0, 0.0, 0.0);
}
