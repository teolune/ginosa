"""
The outline (M17): SAM 2.1 turns a rough shape around a person into a clean mask of them, on
one frame. Reads the frame (raw RGB, 8-bit) and the rough shape (raw, one byte a pixel, >127
inside) at width x height; writes the outline (raw, 0 or 255) and prints JSON about it.

  python outline.py <sam.pt> <width> <height> <frame.rgb> <rough.raw> <outline.raw>
"""
import json
import sys
import time

import numpy as np

from common import load_sam, log

model, width, height, frame_path, rough_path, out_path = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5], sys.argv[6]
start = time.time()
picture = np.fromfile(frame_path, dtype=np.uint8).reshape(height, width, 3)
rough = np.fromfile(rough_path, dtype=np.uint8).reshape(height, width) > 127
if not rough.any():
    print(json.dumps({"ok": False, "error": "The rough shape is empty"}))
    sys.exit(0)
ys, xs = np.nonzero(rough)
box = np.array([[xs.min(), ys.min(), xs.max(), ys.max()]], dtype=np.float32)
predictor = load_sam(model)
predictor.set_image(picture)
masks, scores, _ = predictor.predict(box=box, multimask_output=True)
# Of SAM's three guesses, the one that best fills the rough shape without spilling out of it
# (weighted by how sure SAM is): the person, not just their shirt, and not the room.
area = rough.sum()
best, best_value = 0, -1.0
for i, m in enumerate(masks):
    m = m > 0
    inside = (m & rough).sum() / area
    spill = (m & ~rough).sum() / max(1, m.sum())
    value = float(scores[i]) * inside * (1 - spill)
    if value > best_value:
        best, best_value = i, value
chosen = masks[best] > 0
(chosen.astype(np.uint8) * 255).tofile(out_path)
log(f"outline in {time.time() - start:.1f} s")
print(json.dumps({"ok": True, "score": round(float(scores[best]), 3), "covers": round(float(chosen.mean()), 4), "insideRough": round(float((chosen & rough).sum() / area), 3), "seconds": round(time.time() - start, 2)}))
