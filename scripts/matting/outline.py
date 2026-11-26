"""
The outline (M17): SAM 2.1 turns a rough shape around a person into a clean mask of them, on
one frame. Reads the frame (raw RGB or RGBA, 8-bit) and the rough shape (raw, one byte a pixel, >127
inside) at width x height; writes the outline (raw, 0 or 255) and prints JSON about it.

  python outline.py <sam.pt> <width> <height> <frame.rgb> <rough.raw> <outline.raw>
"""
import json
import sys
import time

import numpy as np

from common import choose_outline, load_sam, log, outline_candidates

model, width, height, frame_path, rough_path, out_path = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5], sys.argv[6]
start = time.time()
raw = np.fromfile(frame_path, dtype=np.uint8)
picture = np.ascontiguousarray(raw.reshape(height, width, raw.size // (width * height))[:, :, :3])
rough = np.fromfile(rough_path, dtype=np.uint8).reshape(height, width) > 127
if not rough.any():
    print(json.dumps({"ok": False, "error": "The rough shape is empty"}))
    sys.exit(0)
predictor = load_sam(model)
candidates = outline_candidates(predictor, picture, rough)
best = choose_outline(candidates)
chosen = candidates[best]["mask"]
(chosen.astype(np.uint8) * 255).tofile(out_path)
# Every candidate too (beside the outline: <outline>.<n>), for comparing how they're chosen.
for i, c in enumerate(candidates):
    (c["mask"].astype(np.uint8) * 255).tofile(f"{out_path}.{i}")
log(f"outline in {time.time() - start:.1f} s")
area = rough.sum()
print(json.dumps({"ok": True, "chosen": best, "score": round(candidates[best]["score"], 3), "covers": round(float(chosen.mean()), 4), "insideRough": round(float((chosen & rough).sum() / area), 3), "seconds": round(time.time() - start, 2), "candidates": [{k: (round(v, 4) if isinstance(v, float) else v) for k, v in c.items() if k != "mask"} for c in candidates]}))
