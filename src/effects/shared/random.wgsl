// The same random numbers as shared/random.ts (PCG's output hash, on 32-bit integers).
fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
fn hash4(a: u32, b: u32, c: u32, d: u32) -> u32 { return pcg(a + pcg(b + pcg(c + pcg(d)))); }
fn uniform01(h: u32) -> f32 { return (f32(h >> 8u) + 0.5) / 16777216.0; }
