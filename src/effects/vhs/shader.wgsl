// VHS & CRT: tape wobble, a tracking tear, colour bleed, tape noise, scanlines and a curved screen. Mirrors reference.ts.
// Everything is laid out on 480 lines, so it looks the same at any resolution.
fn tapeRandom(a: i32, b: i32, salt: u32) -> f32 { return uniform01(hash4(bitcast<u32>(a), bitcast<u32>(b), bitcast<u32>(i32(frameIndex())), salt)); }

fn tapeLuma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }

fn effect(px: vec2f) -> vec4f {
  let size = imageSize();
  let t = frameIndex();
  let wobble = params.wobble / 100.0;
  let tracking = params.tracking / 100.0;
  let bleed = params.bleed / 100.0;
  let soft = params.soft / 100.0;
  let noise = params.noise / 100.0;
  let scan = params.scanlines / 100.0;
  let curve = params.curve / 100.0;
  if (max(max(max(wobble, tracking), max(bleed, soft)), max(max(noise, scan), max(curve, params.fade / 100.0))) <= 0.0) { return inputNearest(px); }
  var uv = px / size;
  if (curve > 0.0) {
    let q = uv * 2.0 - 1.0;
    let bent = q * (1.0 + curve * 0.16 * q.yx * q.yx);
    if (any(abs(bent) > vec2f(1.0))) { return vec4f(0.0, 0.0, 0.0, inputNearest(px).a); }
    uv = bent * 0.5 + 0.5;
  }
  let line = i32(floor(uv.y * 480.0 + 0.001));
  let l = f32(line);
  // The tear: a band that rolls up the picture, taller and wilder the higher Tracking is.
  let band = 1.13 - (t * 0.021 - floor(t * 0.021)) * 1.26;
  let inBand = (1.0 - smoothstep(0.0, 0.05 + 0.3 * tracking, abs(uv.y - band))) * tracking;
  var shift = wobble * (0.0035 * (sin(l * 0.045 + t * 0.35) + sin(l * 0.013 - t * 0.21)) + 0.0025 * (tapeRandom(line, 0, 1u) * 2.0 - 1.0));
  shift += inBand * (0.03 + 0.12 * tapeRandom(line / 4, 0, 2u));
  shift += (0.5 * tracking + 0.3 * wobble) * smoothstep(0.965, 1.0, uv.y) * 0.08;
  let x = (uv.x - shift) * size.x;
  let y = uv.y * size.y;

  // Sharp-ish brightness, and colour blurred along the line and late, as tape records them.
  var luma = 0.0;
  for (var k = -2; k <= 2; k++) { luma += (3.0 - abs(f32(k))) / 9.0 * tapeLuma(inputAt(vec2f(x + f32(k) * soft * 0.0016 * size.x, y)).rgb); }
  var chroma = vec2f(0.0);
  for (var k = 0; k < 9; k++) {
    let c = inputAt(vec2f(x + (f32(k) / 8.0 * -0.03 + 0.005) * bleed * size.x, y)).rgb;
    let v = tapeLuma(c);
    chroma += vec2f(c.r - v, c.b - v) / 9.0;
  }
  chroma *= 1.0 - params.fade / 100.0;

  let cell = i32(floor(uv.x * 360.0 + 0.001));
  luma += noise * 0.22 * (tapeRandom(line, cell, 3u) - 0.5);
  // Dropouts, and snow in the tear.
  let start = tapeRandom(line, 0, 5u);
  if (tapeRandom(line, 0, 4u) < noise * 0.006 && uv.x > start && uv.x < start + 0.12) { luma = mix(luma, 1.0, 0.7); }
  if (tapeRandom(line, cell / 5, 6u) < inBand * 0.35) { luma = mix(luma, 1.0, 0.6); }

  let r = luma + chroma.x;
  let b = luma + chroma.y;
  var rgb = vec3f(r, (luma - 0.299 * r - 0.114 * b) / 0.587, b);
  // 240 scanlines, fading out on pictures too small to draw them.
  let deep = scan * 0.7 * clamp((size.y / 240.0 - 1.5) / 1.5, 0.0, 1.0);
  rgb *= (1.0 - deep * (0.5 - 0.5 * cos(uv.y * 240.0 * 6.28318530718))) / (1.0 - deep * 0.4);
  if (curve > 0.0) {
    let q = uv * 2.0 - 1.0;
    rgb *= 1.0 - 0.35 * curve * dot(q * q, q * q);
  }
  return vec4f(max(rgb, vec3f(0.0)), inputNearest(px).a);
}
