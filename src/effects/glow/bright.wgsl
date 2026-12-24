// Glow pass 1: only the parts brighter than Threshold, made smaller (linear light, premultiplied).
fn prepass(texel: vec2i) -> vec4f {
  let f = glowFactor(passSize().y);
  let t = params.threshold / 100.0;
  var sum = vec4f(0.0);
  for (var y = 0; y < f; y++) {
    for (var x = 0; x < f; x++) {
      let c = inputLoad(texel * f + vec2i(x, y));
      let d = toDisplay(c.rgb);
      let w = smoothstep(t - 0.1, t + 0.1, max(d.r, max(d.g, d.b)));
      sum += vec4f(c.rgb * c.a * w, 1.0);
    }
  }
  return sum / f32(f * f);
}
