// Glow pass 2: blurred across, widely in the left half and tightly in the right.
fn prepass(texel: vec2i) -> vec4f {
  let w = prepassSize().x;
  let tight = texel.x >= w;
  let sigma = glowSigma(glowFactor(passSize().y), tight);
  let reach = i32(ceil(sigma * 3.0));
  let x = texel.x % w;
  var sum = vec4f(0.0);
  var weights = 0.0;
  for (var i = -reach; i <= reach; i++) {
    let k = exp(-f32(i * i) / (2.0 * sigma * sigma));
    sum += k * prepassLoad(vec2i(clamp(x + i, 0, w - 1), texel.y));
    weights += k;
  }
  return sum / weights;
}
