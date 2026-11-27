"""
Checks an export against its AI Matte (M17 test): the clip, shown only where its matte is, over
black. Reads the export (its clip area, cropped and scaled to the clip's size), the clip and the
matte; prints JSON: per frame, the mean difference between the export and clip x matte (0-1),
and how bright the export is where the matte is empty.

  python check-export.py <export> <clip.mp4> <matte.mp4> <crop: w:h:x:y> <width> <height>
"""
import json
import subprocess
import sys

import numpy as np

export, footage, matte_path, crop, W, H = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]), int(sys.argv[6])


def frames(path: str, fmt: str, channels: int, before: str = "") -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"{before}scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", fmt, "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.uint8).reshape(-1, H, W, channels).astype(np.float32) / 255


out = frames(export, "rgb24", 3, f"crop={crop},")
clip = frames(footage, "rgb24", 3)
matte = frames(matte_path, "gray", 1)
n = min(len(out), len(clip), len(matte))
errors = [float(np.abs(out[i] - clip[i] * matte[i]).mean()) for i in range(n)]
outside = [float(out[i][matte[i][:, :, 0] < 0.02].mean()) if (matte[i] < 0.02).any() else 0.0 for i in range(n)]
print(json.dumps({"frames": n, "exportFrames": int(len(out)), "meanError": round(float(np.mean(errors)), 4), "worstError": round(float(np.max(errors)), 4), "worstFrame": int(np.argmax(errors)), "outsideMean": round(float(np.mean(outside)), 4)}))
