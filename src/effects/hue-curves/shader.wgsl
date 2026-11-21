// Hue Curves. Mirrors reference.ts. The input arrives as OKLab (colourSpace 'oklab').

const TAU: f32 = 6.28318530718;
// The chroma counted as full saturation (the right of Sat vs Sat): about the most an sRGB colour has.
const FULL_CHROMA: f32 = 0.33;

fn effect(px: vec2f) -> vec4f {
  let src = inputAt(px);
  let c = length(src.yz);
  var h = 0.0;
  if (c > 1e-7) { h = atan2(src.z, src.y); }
  let hx = fract(h / TAU);
  let sat = 8.0 * curveAt(CURVE_hueSat, hx) * curveAt(CURVE_lumaSat, clamp(src.x, 0.0, 1.0)) * curveAt(CURVE_satSat, clamp(c / FULL_CHROMA, 0.0, 1.0));
  let turn = (curveAt(CURVE_hueHue, hx) - 0.5) * TAU;
  // Greys have no hue: Hue vs Luma leaves them be.
  let w = smoothstep(0.02, 0.06, c);
  let l = mix(src.x, src.x * (0.5 + curveAt(CURVE_hueLuma, hx)), w);
  let c2 = c * sat;
  return vec4f(l, c2 * cos(h + turn), c2 * sin(h + turn), src.w);
}
