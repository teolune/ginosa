"""Checks MatAnyone 2 loads and mattes a small picture on this Mac's GPU (matting-setup's last step)."""
import sys
import time

import torch

from common import load, sync

model_path = sys.argv[1]
start = time.time()
processor, dev = load(model_path)
image = torch.rand(3, 256, 256, device=dev)
mask = torch.zeros(256, 256, device=dev)
mask[64:192, 80:176] = 255
with torch.inference_mode():
    processor.step(image, mask, objects=[1])
    out = processor.step(image, first_frame_pred=True)
    alpha = processor.output_prob_to_mask(out)
sync(dev)
print(f"  \033[32m✓\033[0m Matted a test picture on {dev.type.upper()} in {time.time() - start:.1f} s (alpha {float(alpha.min()):.2f}–{float(alpha.max()):.2f})")

if len(sys.argv) > 2:
    import numpy as np
    from common import load_sam

    start = time.time()
    predictor = load_sam(sys.argv[2])
    picture = np.zeros((256, 256, 3), dtype=np.uint8)
    picture[64:192, 80:176] = (220, 180, 150)
    predictor.set_image(picture)
    found, _, _ = predictor.predict(box=np.array([[70, 54, 186, 202]]), multimask_output=False)
    inside = float(found[0][64:192, 80:176].mean())
    print(f"  \033[32m✓\033[0m Outlined a test shape with SAM 2.1 in {time.time() - start:.1f} s ({inside:.0%} of it found)")
