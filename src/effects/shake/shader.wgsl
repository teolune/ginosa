// Shake: the picture at a new random place, angle and size every few frames. Mirrors reference.ts.
fn shakeRandom(k: i32) -> vec4f {
  let s = u32(floor(params.seed + 0.5));
  let u = bitcast<u32>(k);
  return vec4f(uniform01(hash4(s, u, 0u, 11u)) * 2.0 - 1.0, uniform01(hash4(s, u, 1u, 11u)) * 2.0 - 1.0, uniform01(hash4(s, u, 2u, 11u)) * 2.0 - 1.0, uniform01(hash4(s, u, 3u, 11u)));
}

// The pose at a time in frames: smooth glides between places, jerky jumps in the last frame before each.
fn shakePose(t: f32) -> vec4f {
  let every = max(floor(params.every + 0.5), 1.0);
  let k = floor(t / every);
  let into = t - k * every;
  var f = clamp(into - (every - 1.0), 0.0, 1.0);
  if (u32(params.style + 0.5) == 0u) { f = into / every; f = f * f * (3.0 - 2.0 * f); }
  return mix(shakeRandom(i32(k)), shakeRandom(i32(k) + 1), f);
}

fn shakeFrom(px: vec2f, t: f32) -> vec2f {
  let size = imageSize();
  let pose = shakePose(t);
  let way = u32(params.direction + 0.5);
  var shift = pose.xy * params.amount / 100.0 * size.y;
  if (way == 1u) { shift.y = 0.0; }
  if (way == 2u) { shift.x = 0.0; }
  let r = radians(pose.z * params.rotation);
  let z = 1.0 + pose.w * params.zoom / 100.0;
  let d = (px - size * 0.5 - shift) / z;
  return size * 0.5 + vec2f(cos(r) * d.x + sin(r) * d.y, -sin(r) * d.x + cos(r) * d.y);
}

fn effect(px: vec2f) -> vec4f {
  if (params.amount <= 0.0 && params.rotation <= 0.0 && params.zoom <= 0.0) { return inputNearest(px); }
  let shutter = clamp(params.blur / 100.0, 0.0, 1.0);
  if (shutter <= 0.0) { return straight(mirrorAt(shakeFrom(px, frameIndex()))); }
  var sum = vec4f(0.0);
  for (var j = 0; j < 8; j++) { sum += mirrorFast(shakeFrom(px, frameIndex() - shutter * f32(j) / 8.0)); }
  return straight(sum / 8.0);
}
