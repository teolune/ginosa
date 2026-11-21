// HSL Secondary: the correction, where the key picks. Linear light in and out. Mirrors reference.ts.

const TEMP_R: vec4f = vec4f(0.62554, -0.01658, -0.05028, 0.01949);
const TEMP_G: vec4f = vec4f(-0.06357, -0.07285, 0.00165, 0.00628);
const TEMP_B: vec4f = vec4f(-1.20192, -0.14377, 0.03516, -0.02803);
const TINT_STOPS: f32 = 1.0;
// A full push of the wheel: the strongest channel moves by this many stops.
const WHEEL_STOPS: f32 = 0.5;
const SHARPEN: f32 = 1.5;
// Grey for Show Mask (display 0.5).
const MASK_GREY: f32 = 0.18946457;

fn tempPoly(c: vec4f, t: f32) -> f32 { return t * (c.x + t * (c.y + t * (c.z + t * c.w))); }

fn hslWheelColour(hueDeg: f32) -> vec3f {
  let t = radians(hueDeg);
  let cb = sin(t);
  let cr = cos(t);
  let d = vec3f(1.5748 * cr, -0.18732427 * cb - 0.46812427 * cr, 1.8556 * cb);
  return d / max(abs(d.x), max(abs(d.y), abs(d.z)));
}

fn powPositive(x: f32, y: f32) -> f32 {
  if (x <= 0.0) { return 0.0; }
  return pow(x, y);
}

fn hslCorrect(lin0: vec3f) -> vec3f {
  let t = params.temperature / 100.0;
  let g = (params.tint / 100.0) * TINT_STOPS;
  var gains = exp2(vec3f(tempPoly(TEMP_R, t) + g / 3.0, tempPoly(TEMP_G, t) - 2.0 * g / 3.0, tempPoly(TEMP_B, t) + g / 3.0) + WHEEL_STOPS * (params.wheelAmount / 100.0) * hslWheelColour(params.wheelHue));
  gains = gains / dot(gains, vec3f(0.2126, 0.7152, 0.0722));
  let lab = toOklab(max(lin0, vec3f(0.0)) * gains);
  let k = exp2(params.contrast / 100.0);
  let l0 = clamp(lab.x, 0.0, 1.0);
  var l = 1.0 - 0.5 * powPositive(2.0 * (1.0 - l0), k);
  if (l0 < 0.5) { l = 0.5 * powPositive(2.0 * l0, k); }
  l = l + max(lab.x - 1.0, 0.0);
  var f = 1.0;
  if (lab.x > 1e-6) { f = clamp(l / lab.x, 0.0, 4.0); }
  let ab = lab.yz * f * (params.saturation / 100.0);
  return max(fromOklab(vec3f(l, ab)), vec3f(0.0));
}

fn effect(px: vec2f) -> vec4f {
  let src = inputAt(px);
  var lin = src.rgb;
  let a = params.sharpen / 100.0 * SHARPEN;
  if (a > 0.0) {
    let s = frame.pixelScale;
    let around = (inputAt(px + vec2f(s, 0.0)).rgb + inputAt(px - vec2f(s, 0.0)).rgb + inputAt(px + vec2f(0.0, s)).rgb + inputAt(px - vec2f(0.0, s)).rgb) * 0.25;
    lin = lin + a * (lin - around);
  }
  var key = clamp(prepassLoad(vec2i(floor(px))).r, 0.0, 1.0);
  if (params.invert > 0.5) { key = 1.0 - key; }
  let corrected = hslCorrect(lin);
  let out = mix(src.rgb, corrected, key);
  // Show Mask: 1 colour on grey, 2 colour on black, 3 white on black (the key as display grey).
  let show = u32(params.showMask + 0.5);
  if (show == 1u) { return vec4f(mix(vec3f(MASK_GREY), corrected, key), src.a); }
  if (show == 2u) { return vec4f(corrected * key, src.a); }
  if (show == 3u) { return vec4f(vec3f(pow(key, 2.4)), src.a); }
  return vec4f(out, src.a);
}
