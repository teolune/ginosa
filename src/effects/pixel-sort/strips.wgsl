// Pixel Sort pass 1: the picture as strips, each place the mean of the pixels it stands for.
fn prepass(texel: vec2i) -> vec4f {
  let f = sortFactor(passSize().y);
  let thick = sortThick();
  let c = min(texel.x * thick + thick / 2, sortAcross() - 1);
  var sum = vec4f(0.0);
  for (var i = 0; i < f; i++) {
    let s = min(texel.y * f + i, sortAlong() - 1);
    let v = inputLoad(select(vec2i(s, c), vec2i(c, s), sortVertical()));
    sum += vec4f(v.rgb * v.a, v.a);
  }
  return sum / f32(f);
}
