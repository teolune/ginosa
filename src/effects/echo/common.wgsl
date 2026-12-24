// Echo: whether a new copy is made on this frame (the first one always is).
fn echoStamp() -> bool {
  if (framesSinceReset() < 0.5) { return true; }
  if (u32(params.timing + 0.5) == 1u) {
    let note = noteBeats(u32(params.note + 0.5));
    let at = beatPosition() + beatsPerFrame() * 0.5;
    // A hair over, so a note that falls exactly between two frames always counts for the same one.
    return floor(at / note + 0.001) != floor((at - beatsPerFrame()) / note + 0.001);
  }
  let every = max(floor(params.every + 0.5), 1.0);
  let n = framesSinceReset();
  return n - floor(n / every) * every < 0.5;
}
