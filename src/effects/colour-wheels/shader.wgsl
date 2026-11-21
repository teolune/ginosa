// Colour Wheels. Mirrors reference.ts. Display values in, display values out.

// How far a full push moves each: lift (black), gamma (an exponent, in stops) and gain (stops).
const LIFT_COLOUR: f32 = 0.2;
const LIFT_LUMA: f32 = 0.25;
const GAMMA_COLOUR: f32 = 0.6;
const GAMMA_LUMA: f32 = 0.8;
const GAIN_COLOUR: f32 = 0.5;
const GAIN_LUMA: f32 = 1.0;

// The colour for a hue on the wheel (degrees clockwise from the top, as on the vectorscope:
// Cb to the right, Cr up), with no luma, its strongest channel 1.
fn wheelColour(hueDeg: f32) -> vec3f {
  let t = radians(hueDeg);
  let cb = sin(t);
  let cr = cos(t);
  let d = vec3f(1.5748 * cr, -0.18732427 * cb - 0.46812427 * cr, 1.8556 * cb);
  return d / max(abs(d.x), max(abs(d.y), abs(d.z)));
}

fn effect(px: vec2f) -> vec4f {
  let src = inputAt(px);
  let lift = LIFT_COLOUR * (params.shadowsAmount / 100.0) * wheelColour(params.shadowsHue) + vec3f(LIFT_LUMA * params.shadowsLuma / 100.0);
  let gammaStops = GAMMA_COLOUR * (params.midtonesAmount / 100.0) * wheelColour(params.midtonesHue) + vec3f(GAMMA_LUMA * params.midtonesLuma / 100.0);
  let gain = exp2(GAIN_COLOUR * (params.highlightsAmount / 100.0) * wheelColour(params.highlightsHue) + vec3f(GAIN_LUMA * params.highlightsLuma / 100.0));
  let x = src.rgb;
  let y = gain * (x + lift * (vec3f(1.0) - x));
  // Gamma: above 0 brightens the middle (black and white stay).
  let e = exp2(-gammaStops);
  let out = vec3f(select(0.0, pow(y.r, e.r), y.r > 0.0), select(0.0, pow(y.g, e.g), y.g > 0.0), select(0.0, pow(y.b, e.b), y.b > 0.0));
  return vec4f(out, src.a);
}
