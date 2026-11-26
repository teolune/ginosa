"""
Scores a one-person matte against a reference matte of everyone (M17 test on real footage, the
reference recovered from a background remover's result): per frame, how much of the matte the
reference also calls foreground (precision: no background let in), and how well it matches the
reference's people where it is (IoU against the reference within 15 px of the matte). Pixels the reference couldn't tell (128) don't count. Also draws a comparison sheet:
the footage, the matte over a checkerboard, and the reference, on a few frames.

  python score-reference.py <matte.mp4> <reference.raw[.gz]> <footage.mp4> <width> <height> <sheet.png> <frame,frame,...>
"""
import gzip
import json
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image

matte_path, ref_path, footage, W, H, sheet_path = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]
shown = [int(v) for v in sys.argv[7].split(",")]


def frames(path: str, fmt: str, channels: int) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", fmt, "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.uint8).reshape(-1, H, W, channels) if channels > 1 else np.frombuffer(raw, dtype=np.uint8).reshape(-1, H, W)


matte = frames(matte_path, "gray", 1)
picture = frames(footage, "rgb24", 3)
data = gzip.open(ref_path).read() if ref_path.endswith(".gz") else open(ref_path, "rb").read()
ref = np.frombuffer(data, dtype=np.uint8).reshape(-1, H, W)
n = min(len(matte), len(ref))
precision, person_iou, present = [], [], []
for i in range(n):
    known = ref[i] != 128
    fg = ref[i] == 255
    ours = matte[i] > 128
    o = ours & known
    if o.sum() < 200:
        present.append(False)
        precision.append(None)
        person_iou.append(None)
        continue
    present.append(True)
    precision.append(float((o & fg).sum() / o.sum()))
    # The reference's people within 15 px of the matte (players touching in the reference are one
    # shape, so whole shapes can't be told apart): what the matte should cover there.
    near = cv2.dilate(ours.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))) > 0
    person = fg & near
    union = ((ours | person) & known).sum()
    person_iou.append(float(((ours & person) & known).sum() / union) if union else 1.0)

checker = ((np.indices((H, W)).sum(axis=0) // 1) % 2).astype(np.uint8)
yy, xx = np.indices((H, W))
checker = np.where(((yy // 22) + (xx // 22)) % 2 == 0, 241, 174).astype(np.float32)[:, :, None]
rows = []
for f in shown:
    if f >= n:
        continue
    a = matte[f].astype(np.float32)[:, :, None] / 255
    over = (picture[f] * a + checker * (1 - a)).astype(np.uint8)
    r = ref[f]
    reference = np.where(r[:, :, None] == 255, picture[f], np.where(r[:, :, None] == 128, (checker * 0.6).astype(np.uint8), checker.astype(np.uint8)))
    rows.append(np.concatenate([picture[f], over, reference.astype(np.uint8)], axis=1))
sheet = Image.fromarray(np.concatenate(rows, axis=0))
sheet.thumbnail((1800, 4000))
sheet.save(sheet_path)

valid = [p for p in precision if p is not None]
ious = [p for p in person_iou if p is not None]
print(json.dumps({
    "frames": n,
    "framesWithMatte": int(sum(present)),
    "meanPrecision": round(float(np.mean(valid)), 4) if valid else None,
    "worstPrecision": round(float(np.min(valid)), 4) if valid else None,
    "meanPersonIou": round(float(np.mean(ious)), 4) if ious else None,
    "medianPersonIou": round(float(np.median(ious)), 4) if ious else None,
    "precision": [None if p is None else round(p, 3) for p in precision],
    "personIou": [None if p is None else round(p, 3) for p in person_iou],
}))
