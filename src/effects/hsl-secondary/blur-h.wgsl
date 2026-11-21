// Blur: a Gaussian across (sigma half the radius), at most 49 taps.
fn prepass(texel: vec2i) -> vec4f {
  let r = params.blur;
  if (r < 0.5) { return prepassLoad(texel); }
  let step = max(1, i32(ceil(r / 24.0)));
  let reach = i32(ceil(r));
  let sigma = r / 2.0;
  var sum = 0.0;
  var weights = 0.0;
  for (var i = -reach; i <= reach; i = i + step) {
    let w = exp(-f32(i * i) / (2.0 * sigma * sigma));
    sum = sum + w * prepassLoad(texel + vec2i(i, 0)).r;
    weights = weights + w;
  }
  return vec4f(sum / weights, 0.0, 0.0, 1.0);
}
