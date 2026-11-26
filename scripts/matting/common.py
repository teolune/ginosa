"""ginosa's AI matting (M17): loading MatAnyone 2 on this Mac's GPU (Metal), shared by the helper, the check and the speed test."""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

# MatAnyone 2's and SAM 2.1's code, as matting-setup put them (their sources at fixed commits).
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".matting", "src")
SAM_SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".matting", "sam2")
sys.path.insert(0, SRC)
sys.path.insert(0, SAM_SRC)

import torch  # noqa: E402


def device() -> torch.device:
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def processor(net, cfg, dev):
    """A fresh frame-by-frame processor (its own memory) for the loaded model: one per matte."""
    from matanyone2.inference.inference_core import InferenceCore

    return InferenceCore(net, cfg=cfg, device=dev)


def load_model(model_path: str):
    """MatAnyone 2 on the GPU, with its config. Frames are given at the size to work at (the caller scales them)."""
    from hydra import compose, initialize_config_dir
    from omegaconf import open_dict
    from matanyone2.model.matanyone2 import MatAnyone2

    dev = device()
    with initialize_config_dir(version_base="1.3.2", config_dir=os.path.abspath(os.path.join(SRC, "matanyone2", "config")), job_name="ginosa"):
        cfg = compose(config_name="eval_matanyone_config")
    with open_dict(cfg):
        cfg["weights"] = model_path
        cfg["max_internal_size"] = -1
        cfg.model["pretrained_resnet"] = False
    net = MatAnyone2(cfg, single_object=True).to(dev).eval()
    try:
        weights = torch.load(model_path, map_location=dev, weights_only=True)
    except Exception:
        # The model file is checked against its SHA-256 by matting-setup.
        weights = torch.load(model_path, map_location=dev, weights_only=False)
    net.load_weights(weights)
    return net, cfg, dev


def load(model_path: str, max_internal_size: int = -1):
    """
    MatAnyone 2 and its frame-by-frame processor, on the GPU. `max_internal_size`: the shortest
    side it works at (-1: the frames' own). Its two image encoders aren't fetched from ImageNet
    first (MatAnyone 2's own loader does, 150 MB, before its model replaces them).
    """
    from hydra import compose, initialize_config_dir
    from omegaconf import open_dict
    from matanyone2.inference.inference_core import InferenceCore
    from matanyone2.model.matanyone2 import MatAnyone2

    dev = device()
    with initialize_config_dir(version_base="1.3.2", config_dir=os.path.abspath(os.path.join(SRC, "matanyone2", "config")), job_name="ginosa"):
        cfg = compose(config_name="eval_matanyone_config")
    with open_dict(cfg):
        cfg["weights"] = model_path
        cfg["max_internal_size"] = max_internal_size
        cfg.model["pretrained_resnet"] = False
    net = MatAnyone2(cfg, single_object=True).to(dev).eval()
    try:
        weights = torch.load(model_path, map_location=dev, weights_only=True)
    except Exception:
        # The model file is checked against its SHA-256 by matting-setup.
        weights = torch.load(model_path, map_location=dev, weights_only=False)
    net.load_weights(weights)
    return InferenceCore(net, cfg=cfg, device=dev), dev


def load_sam(model_path: str):
    """SAM 2.1 (small) as an image predictor on the GPU."""
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor

    return SAM2ImagePredictor(build_sam2("configs/sam2.1/sam2.1_hiera_s.yaml", model_path, device=str(device())))


def sync(dev: torch.device) -> None:
    if dev.type == "mps":
        torch.mps.synchronize()


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)
