// Blob Tracking pass 5: the slots again, with which boxes each is joined to (slot + 1; 0: none) in row 2.
fn prepass(texel: vec2i) -> vec4f {
  if (texel.y < 2) { return prepassLoad(texel); }
  let lines = u32(params.lines + 0.5);
  let me = prepassLoad(vec2i(texel.x, 1));
  if (lines == 0u || me.z <= 0.0) { return vec4f(0.0); }
  let shape = vec2f(imageSize().x / imageSize().y, 1.0);
  let at = prepassLoad(vec2i(texel.x, 0)).xy * shape;
  var out = vec4f(0.0);
  if (lines == 2u) {
    var next = 1e6;
    for (var j = 0; j < BLOB_SLOTS; j++) {
      let other = prepassLoad(vec2i(j, 1));
      if (other.z > 0.0 && other.x > me.x && other.x < next) { next = other.x; out.x = f32(j + 1); }
    }
    return out;
  }
  let wanted = select(2, 3, lines == 3u);
  for (var n = 0; n < wanted; n++) {
    var near = 1e6;
    var pick = 0;
    for (var j = 0; j < BLOB_SLOTS; j++) {
      if (j == texel.x || prepassLoad(vec2i(j, 1)).z <= 0.0) { continue; }
      if (f32(j + 1) == out.x || f32(j + 1) == out.y) { continue; }
      let d = distance(prepassLoad(vec2i(j, 0)).xy * shape, at);
      if (d < near) { near = d; pick = j + 1; }
    }
    if (n == 0) { out.x = f32(pick); } else if (n == 1) { out.y = f32(pick); } else { out.z = f32(pick); }
  }
  return out;
}
