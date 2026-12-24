// Glow: a tight and a wide glow of the bright parts, tinted, added in linear light. Mirrors reference.ts.
fn glowAt(px: vec2f, half: i32) -> vec3f {
  let small = vec2i(prepassSize().x / 2, prepassSize().y);
  let g = px / f32(glowFactor(small.y)) - 0.5;
  let i0 = vec2i(floor(g));
  let t = g - floor(g);
  let lo = clamp(i0, vec2i(0), small - 1) + vec2i(half * small.x, 0);
  let hi = clamp(i0 + 1, vec2i(0), small - 1) + vec2i(half * small.x, 0);
  let top = mix(prepassLoad(lo).rgb, prepassLoad(vec2i(hi.x, lo.y)).rgb, t.x);
  let bottom = mix(prepassLoad(vec2i(lo.x, hi.y)).rgb, prepassLoad(hi).rgb, t.x);
  return mix(top, bottom, t.y);
}

fn effect(px: vec2f) -> vec4f {
  let c = inputNearest(px);
  if (prepassSize().x < 2) { return c; }
  var glow = glowAt(px, 0) + glowAt(px, 1) * 0.5;
  let weights = vec3f(0.2126, 0.7152, 0.0722);
  let h = radians(params.hue);
  let tint = max(fromOklab(vec3f(0.75, 0.17 * cos(h), 0.17 * sin(h))), vec3f(0.0));
  glow = mix(glow, tint * dot(glow, weights) / dot(tint, weights), clamp(params.tint / 100.0, 0.0, 1.0));
  return vec4f(c.rgb + glow * params.amount / 100.0, c.a);
}
