// Blur: a Gaussian down (out to three sigma), on the reduced picture.
fn prepass(texel: vec2i) -> vec4f {
  if (u32(params.direction + 0.5) == 1u) { return prepassLoad(texel); }
  let sigma = blurSigma(blurFactors(passSize()).y);
  let reach = i32(ceil(sigma * 3.0));
  var sum = vec4f(0.0);
  var weights = 0.0;
  for (var i = -reach; i <= reach; i++) {
    let w = exp(-f32(i * i) / (2.0 * sigma * sigma));
    sum += w * prepassLoad(texel + vec2i(0, i));
    weights += w;
  }
  return sum / weights;
}
