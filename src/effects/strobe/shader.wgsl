// Strobe: flashes to a colour (or a negative) on the beat grid, every few frames, or held on. Mirrors reference.ts.
fn strobeOn() -> bool {
  let timing = u32(params.timing + 0.5);
  let share = clamp(params.hold / 100.0, 0.0, 1.0);
  if (timing == 2u) { return true; }
  if (timing == 1u) {
    let every = max(floor(params.every + 0.5), 1.0);
    let n = frameIndex() - floor(frameIndex() / every) * every;
    return n < max(floor(share * every + 0.5), 1.0);
  }
  // At least a frame long, whatever the note.
  let note = noteBeats(u32(params.note + 0.5));
  let at = beatPosition() + beatsPerFrame() * 0.5;
  return at - floor(at / note + 0.001) * note < max(share * note, beatsPerFrame()) - 0.001 * note;
}

fn effect(px: vec2f) -> vec4f {
  let c = inputNearest(px);
  if (!strobeOn()) { return c; }
  let look = u32(params.look + 0.5);
  var flash = vec3f(1.0);
  if (look == 1u) { flash = vec3f(0.0); }
  if (look == 2u) { flash = 1.0 - c.rgb; }
  return vec4f(mix(c.rgb, flash, clamp(params.amount / 100.0, 0.0, 1.0)), c.a);
}
