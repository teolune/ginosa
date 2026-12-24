// The picture carried on past its edges by mirroring, read bilinearly; premultiplied.
fn mirrorTexel(p: vec2i) -> vec4f {
  let size = vec2i(imageSize());
  let period = size * 2;
  var m = ((p % period) + period) % period;
  m = select(m, period - 1 - m, m >= size);
  let c = inputLoad(m);
  return vec4f(c.rgb * c.a, c.a);
}
fn mirrorAt(s: vec2f) -> vec4f {
  let f = s - 0.5;
  let base = vec2i(floor(f));
  let t = f - floor(f);
  let a = mix(mirrorTexel(base), mirrorTexel(base + vec2i(1, 0)), t.x);
  let b = mix(mirrorTexel(base + vec2i(0, 1)), mirrorTexel(base + vec2i(1, 1)), t.x);
  return mix(a, b, t.y);
}
// The same through the graphics chip's own sampler, for effects that average many places.
fn mirrorFast(s: vec2f) -> vec4f {
  let size = imageSize();
  let m = s - floor(s / (size * 2.0)) * size * 2.0;
  let c = inputAt(select(m, size * 2.0 - m, m > size));
  return vec4f(c.rgb * c.a, c.a);
}
fn straight(c: vec4f) -> vec4f {
  if (c.a <= 1e-5) { return vec4f(0.0); }
  return vec4f(c.rgb / c.a, c.a);
}
