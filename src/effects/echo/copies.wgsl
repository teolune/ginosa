// Echo's copies, kept from frame to frame: at each stamp the older ones fade (and grow by Drift), and this frame joins them.
fn keptAt(px: vec2f) -> vec4f {
  let size = vec2f(passSize());
  if (any(px < vec2f(0.0)) || any(px > size)) { return vec4f(0.0); }
  let f = px - 0.5;
  let i = vec2i(floor(f));
  let t = f - floor(f);
  return mix(mix(keptLoad(0u, i), keptLoad(0u, i + vec2i(1, 0)), t.x), mix(keptLoad(0u, i + vec2i(0, 1)), keptLoad(0u, i + vec2i(1, 1)), t.x), t.y);
}

fn prepass(texel: vec2i) -> vec4f {
  if (!echoStamp()) { return keptLoad(0u, texel); }
  let c = inputLoad(texel);
  var older = keptLoad(0u, texel);
  if (abs(params.drift) > 0.001) {
    let centre = vec2f(passSize()) * 0.5;
    older = keptAt(centre + (vec2f(texel) + 0.5 - centre) / (1.0 + params.drift / 100.0));
  }
  let last = clamp(params.last / 100.0, 0.0, 1.0);
  let mode = u32(params.mode + 0.5);
  // Darken keeps how dark things were, so fading goes to nothing in every mode.
  if (mode == 1u) { return vec4f(max((1.0 - c.rgb) * c.a, older.rgb * last), 1.0); }
  if (mode == 2u) { return mix(vec4f(c.rgb * c.a, c.a), older, last * 0.8 * step(0.5, framesSinceReset())); }
  return vec4f(max(c.rgb * c.a, older.rgb * last), 1.0);
}
