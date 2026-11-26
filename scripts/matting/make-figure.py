"""
The M17 test clip: a figure (head, body, swinging arms, walking legs) crossing a busy room, and
its true matte. Writes <out>/matte_figure.mp4 (1280x720, 25 fps, 4 s, H.264 with FFmpeg) and
<out>/matte_figure_truth.raw (each frame's figure, one byte a pixel, 0 or 255), and prints JSON.

  python make-figure.py <out folder>
"""
import json
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1]
W, H, FPS, FRAMES = 1280, 720, 25, 100
rng = np.random.default_rng(17)

# The room: a wall gradient, a floor, shelves and pictures, a little grain (fixed per frame).
room = Image.new("RGB", (W, H))
wall = np.zeros((H, W, 3), dtype=np.float32)
wall[:] = np.linspace([150, 140, 120], [110, 105, 95], W)[None, :, :]
wall[int(H * 0.72):] = [90, 70, 55]
room = Image.fromarray(wall.astype(np.uint8))
d = ImageDraw.Draw(room)
for _ in range(14):
    x, y = int(rng.integers(0, W - 160)), int(rng.integers(40, int(H * 0.6)))
    w, h = int(rng.integers(60, 180)), int(rng.integers(40, 140))
    d.rectangle([x, y, x + w, y + h], fill=tuple(int(c) for c in rng.integers(40, 220, 3)), outline=(30, 30, 30), width=3)
d.rectangle([60, int(H * 0.55), 420, int(H * 0.72)], fill=(70, 45, 30))
d.rectangle([880, int(H * 0.5), 1220, int(H * 0.72)], fill=(60, 60, 75))
room = room.filter(ImageFilter.GaussianBlur(1.2))
grain = rng.normal(0, 4, (H, W, 3))


def figure(draw: ImageDraw.ImageDraw, f: int, colour: bool) -> None:
    t = f / FRAMES
    cx = 360 + 560 * t
    bob = 6 * math.sin(f * 0.5)
    top = 170 + bob
    skin, shirt, trousers, shoes = ((222, 182, 150), (40, 90, 200), (45, 45, 60), (25, 20, 20)) if colour else (255, 255, 255, 255)
    swing = 0.55 * math.sin(f * 0.25)

    def limb(x0, y0, length, angle, width, fill):
        x1, y1 = x0 + length * math.sin(angle), y0 + length * math.cos(angle)
        draw.line([x0, y0, x1, y1], fill=fill, width=width)
        draw.ellipse([x1 - width / 2, y1 - width / 2, x1 + width / 2, y1 + width / 2], fill=fill)
        return x1, y1

    # Legs, then body, arms and head over them.
    hip = top + 260
    for side in (-1, 1):
        kx, ky = limb(cx + side * 22, hip, 120, side * swing, 38, trousers)
        fx, fy = limb(kx, ky, 110, side * swing * 0.6, 32, trousers)
        draw.ellipse([fx - 26, fy - 10, fx + 30, fy + 14], fill=shoes)
    draw.rounded_rectangle([cx - 62, top + 70, cx + 62, hip + 20], radius=30, fill=shirt)
    for side in (-1, 1):
        ex, ey = limb(cx + side * 58, top + 90, 100, -side * swing + side * 0.15, 30, shirt)
        limb(ex, ey, 90, -side * swing * 0.8 + side * 0.1, 24, skin)
    draw.rectangle([cx - 14, top + 48, cx + 14, top + 80], fill=skin)
    draw.ellipse([cx - 44, top - 40, cx + 44, top + 58], fill=skin)
    # Hair.
    draw.chord([cx - 46, top - 44, cx + 46, top + 30], 180, 360, fill=(40, 28, 20) if colour else 255)


truth = open(os.path.join(out, "matte_figure_truth.raw"), "wb")
video = os.path.join(out, "matte_figure.mp4")
# prettier-ignore
encoder = subprocess.Popen([
    "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
    "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p", "-g", "25",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", video,
], stdin=subprocess.PIPE)
for f in range(FRAMES):
    frame = room.copy()
    figure(ImageDraw.Draw(frame), f, True)
    pixels = np.clip(np.asarray(frame, dtype=np.float32) + grain, 0, 255).astype(np.uint8)
    encoder.stdin.write(pixels.tobytes())
    mask = Image.new("L", (W, H), 0)
    figure(ImageDraw.Draw(mask), f, False)
    truth.write(np.asarray(mask).tobytes())
encoder.stdin.close()
code = encoder.wait()
truth.close()
print(json.dumps({"ok": code == 0, "video": video, "truth": os.path.join(out, "matte_figure_truth.raw"), "width": W, "height": H, "frames": FRAMES, "fps": FPS}))
