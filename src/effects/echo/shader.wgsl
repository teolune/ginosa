// Echo: the picture with its copies. Mirrors reference.ts.
fn effect(px: vec2f) -> vec4f {
  let c = inputNearest(px);
  let copies = prepassLoad(vec2i(floor(px)));
  let k = clamp(params.amount / 100.0, 0.0, 1.0);
  let mode = u32(params.mode + 0.5);
  if (mode == 1u) { return vec4f(min(c.rgb, 1.0 - copies.rgb * k), c.a); }
  if (mode == 2u) {
    if (copies.a <= 1e-4) { return c; }
    return vec4f(mix(c.rgb, copies.rgb / copies.a, k * 0.6), c.a);
  }
  return vec4f(max(c.rgb, copies.rgb * k), c.a);
}
