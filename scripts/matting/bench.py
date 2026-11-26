"""
The M17 speed test: MatAnyone 2 on this Mac's GPU at several working sizes. Reads a video's
first frames (FFmpeg, as RGB), mattes them from a first-frame mask (a box in the middle, or a
PNG), and prints JSON: frames per second at each size (after the 10 warm-up steps the
reference script uses), the time to load, and the GPU memory it used.

  python bench.py <model.pth> <video> <frames> <sizes, e.g. 1080,720,540> [mask.png]
"""
import json
import subprocess
import sys
import time

import numpy as np
import torch

from common import load_model, log, processor, sync

model_path, video, count, sizes = sys.argv[1], sys.argv[2], int(sys.argv[3]), [int(s) for s in sys.argv[4].split(",")]
mask_path = sys.argv[5] if len(sys.argv) > 5 else None

probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", video], capture_output=True, text=True, check=True)
width, height = [int(v) for v in probe.stdout.strip().split(",")[:2]]
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-frames:v", str(count), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, height, width, 3)
if mask_path:
    from PIL import Image
    mask_np = np.array(Image.open(mask_path).convert("L").resize((width, height)))
else:
    mask_np = np.zeros((height, width), dtype=np.uint8)
    mask_np[height // 5: height * 4 // 5, width * 3 // 8: width * 5 // 8] = 255

results = {"video": video, "size": [width, height], "frames": int(frames.shape[0]), "runs": []}
WARMUP = 10
t0 = time.time()
net, cfg, dev = load_model(model_path)
results["loadSeconds"] = round(time.time() - t0, 2)
log(f"loaded in {results['loadSeconds']} s")
full_mask = torch.from_numpy(mask_np).float()
for size in sizes:
    short = min(width, height)
    scale = min(1.0, size / short)
    h, w = int(round(height * scale)), int(round(width * scale))
    if dev.type == "mps":
        torch.mps.empty_cache()
    proc = processor(net, cfg, dev)
    # The mask and frames at the working size (as ginosa will send them).
    mask = torch.nn.functional.interpolate(full_mask[None, None], size=(h, w), mode="nearest")[0, 0].to(dev)
    times = []
    with torch.inference_mode():
        for i in range(-WARMUP, frames.shape[0]):
            image = torch.from_numpy(frames[max(0, i)]).permute(2, 0, 1).float() / 255.0
            if scale < 1:
                # On the CPU: Metal's area filter only takes whole-number ratios.
                image = torch.nn.functional.interpolate(image[None], size=(h, w), mode="area")[0]
            image = image.to(dev)
            t = time.time()
            if i == -WARMUP:
                proc.step(image, mask, objects=[1])
                out = proc.step(image, first_frame_pred=True)
            elif i < 0:
                out = proc.step(image, first_frame_pred=True)
            else:
                out = proc.step(image)
            alpha = proc.output_prob_to_mask(out)
            alpha_np = alpha.cpu().numpy()
            sync(dev)
            if i >= 0:
                times.append(time.time() - t)
            log(f"{size}: step {i}: {1000 * (time.time() - t):.0f} ms")
    steady = times[2:] if len(times) > 4 else times
    run = {
        "workingSize": [w, h],
        "fps": round(len(steady) / sum(steady), 2),
        "msPerFrame": round(1000 * sum(steady) / len(steady), 1),
        "slowestMs": round(1000 * max(steady), 1),
        "alphaMean": round(float(alpha_np.mean()), 3),
    }
    if dev.type == "mps":
        run["gpuMemoryMB"] = round(torch.mps.driver_allocated_memory() / 1e6)
    results["runs"].append(run)
    log(f"{size}: {run['fps']} fps")
    del proc
results["device"] = dev.type
results["torch"] = torch.__version__
print(json.dumps(results))
