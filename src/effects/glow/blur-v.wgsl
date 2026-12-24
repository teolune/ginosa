// Glow pass 3: both halves blurred down.
fn prepass(texel: vec2i) -> vec4f {
  let tight = texel.x >= passSize().x / 2;
  let sigma = glowSigma(glowFactor(passSize().y), tight);
  let reach = i32(ceil(sigma * 3.0));
  var sum = vec4f(0.0);
  var weights = 0.0;
  for (var i = -reach; i <= reach; i++) {
    let k = exp(-f32(i * i) / (2.0 * sigma * sigma));
    sum += k * prepassLoad(texel + vec2i(0, i));
    weights += k;
  }
  return sum / weights;
}
