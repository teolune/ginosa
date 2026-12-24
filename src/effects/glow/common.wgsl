// Glow's sizes, as size.ts works them out.
fn glowFactor(smallHeight: i32) -> i32 {
  let full = i32(imageSize().y + 0.5);
  for (var f = 1; f <= 32; f = f * 2) {
    if ((full + f - 1) / f == smallHeight) { return f; }
  }
  return 1;
}
// Sigma on the reduced picture, less what making it smaller and larger again adds (as Blur); the tight one is a fifth of the wide.
fn glowSigma(f: i32, tight: bool) -> f32 {
  var s = max(params.radius, 0.5) / 100.0 * 0.125 * imageSize().y / f32(f);
  if (tight) { s = s / 5.0; }
  if (f == 1) { return max(s, 0.05); }
  return sqrt(max(s * s - 0.25, 0.01));
}
