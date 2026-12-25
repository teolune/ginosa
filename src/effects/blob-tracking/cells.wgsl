// Blob Tracking pass 1 (kept): each cell's brightness, how much it moved lately, and its colour (OKLab a, b).
fn prepass(texel: vec2i) -> vec4f {
  let cell = imageSize() / vec2f(passSize());
  var rgb = vec3f(0.0);
  for (var y = 0; y < 8; y++) {
    for (var x = 0; x < 8; x++) {
      let c = inputAt((vec2f(texel) + (vec2f(f32(x), f32(y)) + 0.5) / 8.0) * cell);
      rgb += c.rgb * c.a / 64.0;
    }
  }
  let luma = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  var moved = 0.0;
  if (hasPrevious()) {
    let before = keptLoad(0u, texel);
    moved = max(before.y * 0.6, clamp((abs(luma - before.x) - 0.012) * 7.0, 0.0, 1.0));
  }
  return vec4f(luma, moved, toOklab(toLinear(rgb)).yz);
}
