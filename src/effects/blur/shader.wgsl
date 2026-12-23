// Blur: the reduced, blurred picture drawn back at full size (bilinear). Mirrors reference.ts.
fn effect(px: vec2f) -> vec4f {
  let small = prepassSize();
  if (all(small == vec2i(1))) { return inputNearest(px); }
  let g = px / vec2f(blurFactors(small)) - 0.5;
  let i0 = vec2i(floor(g));
  let t = g - floor(g);
  let c = mix(mix(prepassLoad(i0), prepassLoad(i0 + vec2i(1, 0)), t.x), mix(prepassLoad(i0 + vec2i(0, 1)), prepassLoad(i0 + vec2i(1, 1)), t.x), t.y);
  if (c.a <= 1e-6) { return vec4f(0.0); }
  return vec4f(c.rgb / c.a, c.a);
}
