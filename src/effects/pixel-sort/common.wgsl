// Pixel Sort's layout, as size.ts works it out: texel.x is the strip, texel.y the place along it.
fn sortVertical() -> bool { return u32(params.direction + 0.5) < 2u; }
fn sortAlong() -> i32 { let s = vec2i(imageSize() + 0.5); return select(s.x, s.y, sortVertical()); }
fn sortAcross() -> i32 { let s = vec2i(imageSize() + 0.5); return select(s.y, s.x, sortVertical()); }
fn sortThick() -> i32 { return max(1, i32(floor(params.thickness * imageSize().y / 1080.0 + 0.5))); }
fn sortFactor(cells: i32) -> i32 {
  for (var f = 1; f <= 128; f = f * 2) {
    if ((sortAlong() + f - 1) / f == cells) { return f; }
  }
  return 1;
}
fn sortLuma(c: vec4f) -> f32 { return dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722)); }
fn sortPicked(l: f32) -> bool { return l >= params.low / 100.0 && l <= params.high / 100.0; }
