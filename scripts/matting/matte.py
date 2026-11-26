"""
The matte (M17): SAM 2.1 outlines the person inside the rough shape on the key frame, and
MatAnyone 2 follows them from there through the clip: forwards to its last frame, then, from the
key frame again, backwards to its first. Frames come in on stdin, each a 4-byte little-endian
frame number then width x height RGBA (8-bit): the key frame, those after it in order, then those
before it, nearest first. Each frame's matte (one byte a pixel, 0-255) is written into alpha.raw
at its place (frame number x width x height). Prints JSON lines on stdout: {"stage": ...},
{"outline": {...}}, {"done": n} after each frame, and {"ok": true, ...} at the end.

  python matte.py <matanyone2.pth> <sam.pt> <width> <height> <frames> <key> <rough.raw> <alpha.raw>
"""
import json
import struct
import sys
import time

import numpy as np
import torch

from common import choose_outline, device, load_model, load_sam, log, outline_candidates, processor, sync

model_path, sam_path = sys.argv[1], sys.argv[2]
width, height, frames, key = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])
rough_path, alpha_path = sys.argv[7], sys.argv[8]
# The reference script's warm-up: the first frame again and again, so the matte settles before it moves on.
WARMUP = 10
started = time.time()


def say(**message):
    print(json.dumps(message), flush=True)


def read_exact(n: int) -> bytes:
    data = bytearray()
    stream = sys.stdin.buffer
    while len(data) < n:
        chunk = stream.read(n - len(data))
        if not chunk:
            raise EOFError(f"the frames stopped after {len(data)} of {n} bytes")
        data.extend(chunk)
    return bytes(data)


def next_frame():
    index = struct.unpack("<i", read_exact(4))[0]
    rgba = np.frombuffer(read_exact(width * height * 4), dtype=np.uint8).reshape(height, width, 4)
    return index, rgba[:, :, :3]


def outline(picture: np.ndarray, rough: np.ndarray):
    """SAM 2.1's outline of the person in the rough shape (chosen as outline.py chooses it)."""
    predictor = load_sam(sam_path)
    candidates = outline_candidates(predictor, picture, rough)
    best = candidates[choose_outline(candidates)]
    chosen = best["mask"]
    info = {"score": round(best["score"], 3), "insideRough": round(float((chosen & rough).sum() / rough.sum()), 3), "covers": round(float(chosen.mean()), 4), "kind": best["kind"]}
    del predictor
    return chosen, info


def main():
    rough = np.fromfile(rough_path, dtype=np.uint8).reshape(height, width) > 127
    if not rough.any():
        raise ValueError("The rough shape is empty: draw it round the person")
    alpha = open(alpha_path, "r+b")
    dev = device()

    def write(index: int, matte: torch.Tensor):
        values = (matte.clamp(0, 1) * 255).round().to(torch.uint8).cpu().numpy()
        alpha.seek(index * width * height)
        alpha.write(values.tobytes())

    def to_gpu(picture: np.ndarray) -> torch.Tensor:
        return (torch.from_numpy(np.ascontiguousarray(picture)).permute(2, 0, 1).float() / 255.0).to(dev)

    index, first = next_frame()
    if index != key:
        raise ValueError(f"the first frame should be the key frame {key}, not {index}")
    say(stage="outline")
    person, info = outline(first, rough)
    if not person.any():
        raise ValueError("SAM 2.1 found no one inside the rough shape")
    say(outline=info)
    if dev.type == "mps":
        torch.mps.empty_cache()
    say(stage="loading")
    net, cfg, dev = load_model(model_path)
    mask = torch.from_numpy(person.astype(np.float32) * 255.0).to(dev)
    key_image = to_gpu(first)

    def seed():
        """A fresh processor, started on the key frame with the outline; returns it and the key frame's matte."""
        proc = processor(net, cfg, dev)
        proc.step(key_image, mask, objects=[1])
        out = None
        for _ in range(WARMUP):
            out = proc.step(key_image, first_frame_pred=True)
        return proc, proc.output_prob_to_mask(out)

    done = 0
    say(stage="matting")
    with torch.inference_mode():
        proc, matte = seed()
        write(key, matte)
        done += 1
        say(done=done)
        backwards = False
        expected = key + 1
        while done < frames:
            index, picture = next_frame()
            if not backwards and index == key - 1:
                # From the key frame again, backwards: a fresh memory, seeded the same way.
                backwards = True
                del proc
                if dev.type == "mps":
                    torch.mps.empty_cache()
                proc, _ = seed()
                expected = key - 1
            if index != expected:
                raise ValueError(f"frame {index} came where frame {expected} was expected")
            out = proc.step(to_gpu(picture))
            write(index, proc.output_prob_to_mask(out))
            done += 1
            expected = index - 1 if backwards else index + 1
            if done % 4 == 0 or done == frames:
                sync(dev)
                say(done=done)
    alpha.close()
    say(ok=True, frames=done, seconds=round(time.time() - started, 1), outline=info)


try:
    main()
except Exception as error:  # reported to the interface as it is
    log(f"matte failed: {error}")
    say(ok=False, error=str(error))
    sys.exit(1)
