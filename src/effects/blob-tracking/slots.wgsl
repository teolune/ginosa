// The slots, as pass 4 keeps them: row 0 is where each box is (its centre less half, as shares of the
// width and height; its half width and height as shares of the height), row 1 its number, age in frames,
// strength (0: empty) and frames lost (empty: how many frames before it may look for a target again). Row 2 holds the last New Targets value and the next number.
const BLOB_SLOTS: i32 = 32;
struct Blob { at: vec2f, half: vec2f, id: f32, age: f32, strength: f32, lost: f32 };
fn blobCount() -> i32 { return clamp(i32(floor(params.count + 0.5)), 0, BLOB_SLOTS); }
