// The key, one value per pixel. Denoise keys on the colour averaged over a 3 x 3 spread of up to 4 px.
fn prepass(texel: vec2i) -> vec4f {
  let px = vec2f(texel) + 0.5;
  var lin = inputAt(px).rgb;
  let d = params.denoise / 100.0 * 4.0 * frame.pixelScale;
  if (d > 0.0) {
    var sum = vec3f(0.0);
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) { sum = sum + inputAt(px + vec2f(f32(x), f32(y)) * d).rgb; }
    }
    lin = sum / 9.0;
  }
  return vec4f(hslKey(lin), 0.0, 0.0, 1.0);
}
