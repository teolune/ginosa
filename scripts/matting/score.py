"""
Scores a matte against the true one (M17 test): per frame, how well the matte (over half) and the
truth (over half) overlap (intersection over union), and the matte's mean error in 0-1.

  python score.py <matte.mp4> <truth.raw> <width> <height>
"""
import json
import subprocess
import sys

import numpy as np

matte_path, truth_path, W, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", matte_path, "-vf", f"scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
matte = np.frombuffer(raw, dtype=np.uint8).reshape(-1, H, W)
truth = np.fromfile(truth_path, dtype=np.uint8).reshape(-1, H, W)
n = min(len(matte), len(truth))
ious, errors = [], []
for i in range(n):
    m = matte[i] > 128
    t = truth[i] > 127
    union = (m | t).sum()
    ious.append(float((m & t).sum() / union) if union else 1.0)
    errors.append(float(np.abs(matte[i].astype(np.float32) / 255 - t.astype(np.float32)).mean()))
print(json.dumps({"frames": int(len(matte)), "truthFrames": int(len(truth)), "meanIou": round(float(np.mean(ious)), 4), "worstIou": round(float(np.min(ious)), 4), "worstFrame": int(np.argmin(ious)), "meanError": round(float(np.mean(errors)), 4), "ious": [round(v, 3) for v in ious]}))
