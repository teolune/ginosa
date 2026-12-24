// Pixel Sort: the sorted streaks where there are any, the picture as it was elsewhere. Mirrors reference.ts.
fn effect(px: vec2f) -> vec4f {
  let c = inputNearest(px);
  let cells = prepassSize();
  if (all(cells == vec2i(1))) { return c; }
  let p = select(px.yx, px, sortVertical());
  let strip = i32(floor(p.x)) / sortThick();
  let s = p.y / f32(sortFactor(cells.y));
  if (prepassLoad(vec2i(strip, i32(floor(s)))).a < 0.5) { return c; }
  let i = i32(floor(s - 0.5));
  let t = s - 0.5 - floor(s - 0.5);
  let a = prepassLoad(vec2i(strip, i));
  let b = prepassLoad(vec2i(strip, i + 1));
  let v = a * (1.0 - t) + b * t;
  return vec4f(v.rgb / max(v.a, 1e-4), c.a);
}
