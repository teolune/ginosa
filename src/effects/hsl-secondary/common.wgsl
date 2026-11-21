// HSL Secondary: what the key pass and the main shader share. Mirrors reference.ts.

const FULL_CHROMA: f32 = 0.33;

// A band: 1 inside low–high, fading over `soft` beyond either end.
fn band(x: f32, low: f32, high: f32, soft: f32) -> f32 {
  let s = max(soft, 1e-3);
  return smoothstep(low - s, low, x) * (1.0 - smoothstep(high, high + s, x));
}

// How much of a colour (linear light) the key picks, 0-1.
fn hslKey(lin: vec3f) -> f32 {
  let lab = toOklab(max(lin, vec3f(0.0)));
  let c = length(lab.yz);
  var k = 1.0;
  if (params.hueOn > 0.5) {
    let h = degrees(atan2(lab.z, lab.y));
    var d = abs(h - params.hueCentre);
    d = d - 360.0 * floor(d / 360.0);
    d = min(d, 360.0 - d);
    k = k * (1.0 - smoothstep(params.hueRange, params.hueRange + max(params.hueSoft, 1e-3), d));
    // Greys have no hue.
    k = k * smoothstep(0.005, 0.025, c);
  }
  if (params.satOn > 0.5) { k = k * band(clamp(c / FULL_CHROMA, 0.0, 1.0) * 100.0, params.satLow, params.satHigh, params.satSoft); }
  if (params.lumOn > 0.5) { k = k * band(clamp(lab.x, 0.0, 1.0) * 100.0, params.lumLow, params.lumHigh, params.lumSoft); }
  return k;
}
