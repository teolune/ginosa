// Blur's sizes, as size.ts works them out.

const BLUR_SIGMA_AT_FULL: f32 = 0.125;

// How many times smaller a side was made: the power of two that gives the reduced size
// (read off the size, so it can't disagree with the manifest's).
fn blurReduced(full: i32, small: i32) -> i32 {
  for (var f = 1; f <= 32; f = f * 2) {
    if ((full + f - 1) / f == small) { return f; }
  }
  return 1;
}

fn blurFactors(small: vec2i) -> vec2i {
  let full = vec2i(imageSize() + 0.5);
  return vec2i(blurReduced(full.x, small.x), blurReduced(full.y, small.y));
}

// Sigma on the reduced picture. Making it smaller and drawing it large again blur a little too
// (a box and a triangle one reduced pixel wide: a variance of 1/12 + 1/6), so that comes off.
fn blurSigma(f: i32) -> f32 {
  let s = max(params.amount, 0.0) / 100.0 * BLUR_SIGMA_AT_FULL * imageSize().y / f32(f);
  if (f == 1) { return s; }
  return sqrt(max(s * s - 0.25, 0.01));
}

fn blurPremultiplied(p: vec2i) -> vec4f {
  let c = inputLoad(p);
  return vec4f(c.rgb * c.a, c.a);
}
