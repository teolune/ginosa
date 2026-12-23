// Blur pass 1: the picture made smaller, each pixel the mean of the block it stands for
// (premultiplied, linear light; the picture's edge pixels carry on outside it).
fn prepass(texel: vec2i) -> vec4f {
  let f = blurFactors(passSize());
  var sum = vec4f(0.0);
  for (var y = 0; y < f.y; y++) {
    for (var x = 0; x < f.x; x++) { sum += blurPremultiplied(texel * f + vec2i(x, y)); }
  }
  return sum / f32(f.x * f.y);
}
