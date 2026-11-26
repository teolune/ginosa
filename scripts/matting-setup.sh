#!/usr/bin/env bash
# Sets up AI matting (M17): a Python environment in .matting/venv with PyTorch (running on this
# Mac's GPU through Metal), MatAnyone 2 (S-Lab License 1.0: non-commercial use only) and its
# model (matanyone2.pth, 141 MB, from the MatAnyone 2 release on GitHub, checked against its
# SHA-256), and SAM 2.1 (Apache-2.0) with its small model (184 MB, from Meta), which turns a
# rough shape into the outline MatAnyone 2 starts from. Run it once:  npm run matting-setup
#
# Everything goes in .matting/ in this folder. Delete .matting/ to remove it all. Running it
# again is safe: what's there and right is kept.
set -u

MATANYONE2_COMMIT="0079197acd6d16a741f71558809c06c586c579e0"
# SAM 2.1 (Meta, Apache-2.0): turns a rough shape into a clean outline of the person, the first-frame mask MatAnyone 2 starts from.
SAM2_COMMIT="2b90b9f5ceec907a1c18123530e92e794ad901a4"
SAM_URL="https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_small.pt"
SAM_SIZE="184416285"
SAM_SHA256="6d1aa6f30de5c92224f8172114de081d104bbd23dd9dc5c58996f0cad5dc4d38"
MODEL_URL="https://github.com/pq-yang/MatAnyone2/releases/download/v1.0.0/matanyone2.pth"
MODEL_SHA256="5e9821e4087231427376b437c85bb6e072b41e582314f06fd524f75bc4af5914"
TORCH_VERSION="2.15.0"
root="$(cd "$(dirname "$0")/.." && pwd)"
matting="$root/.matting"
venv="$matting/venv"

say()  { printf '\n\033[1m%s\033[0m\n' "$1"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$1"; }
info() { printf '    %s\n' "$1"; }

say "ginosa: AI matting setup (MatAnyone 2)"
if [[ "$(uname -s)" != "Darwin" || "$(uname -m)" != "arm64" ]]; then bad "This needs a Mac with Apple silicon."; exit 1; fi

# Python 3.10 to 3.13 (PyTorch's builds); stem separation's private Python 3.12 counts too.
minor_of() { "$1" -c 'import sys; print(sys.version_info[1] if sys.version_info[0] == 3 else 0)' 2>/dev/null || echo 0; }
python=""
for m in 12 13 11 10; do
  for candidate in "python3.$m" "/opt/homebrew/bin/python3.$m" "/Library/Frameworks/Python.framework/Versions/3.$m/bin/python3" "/usr/local/bin/python3.$m" "$root/.stems/python/bin/python3.$m"; do
    if command -v "$candidate" >/dev/null 2>&1 && [[ "$(minor_of "$candidate")" == "$m" ]]; then python="$candidate"; break 2; fi
  done
done
if [[ -z "$python" ]]; then
  bad "No Python 3.10–3.13 on this Mac. Run  npm run stems-setup  first (it fetches a private Python 3.12), or  brew install python@3.12, then this again."
  exit 1
fi
ok "Python $("$python" -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])') ($python)"

# MatAnyone 2's code as its source at a fixed commit (its packaging doesn't build with current
# hatchling), in .matting/src; the scripts put it on Python's path.
src="$matting/src"
packages_installed() {
  [[ -x "$venv/bin/python" ]] && "$venv/bin/python" -c "import importlib.metadata as m, sys; sys.exit(0 if m.version('torch') == '$TORCH_VERSION' and m.version('hydra-core') and m.version('iopath') else 1)" >/dev/null 2>&1
}
# (iopath came with SAM 2.1; an environment from before it gets just that.)
if ! packages_installed && [[ -x "$venv/bin/python" ]] && "$venv/bin/python" -c "import importlib.metadata as m, sys; sys.exit(0 if m.version('torch') == '$TORCH_VERSION' else 1)" >/dev/null 2>&1; then
  "$venv/bin/python" -m pip install --quiet --prefer-binary "iopath>=0.1.10" || true
fi
if packages_installed; then
  ok "PyTorch $TORCH_VERSION and the rest are already installed in .matting/venv"
else
  say "Installing PyTorch $TORCH_VERSION into .matting/venv (about 600 MB)…"
  rm -rf "$venv"
  mkdir -p "$matting"
  "$python" -m venv "$venv" || { bad "Couldn't make the Python environment."; exit 1; }
  "$venv/bin/python" -m pip install --quiet --upgrade pip
  # Only what inference needs (MatAnyone 2's own list adds its demo's GUI, training and
  # evaluation tools, some of which don't build for newer Pythons).
  if ! "$venv/bin/python" -m pip install --prefer-binary "torch==$TORCH_VERSION" torchvision "omegaconf>=2.3" "hydra-core>=1.3.2" "numpy>=1.21" "opencv-python-headless>=4.8" "Pillow>=9.5" "tqdm>=4.66" "imageio>=2.25" "typer" "requests" "huggingface_hub" "safetensors" "iopath>=0.1.10"; then
    bad "pip couldn't install PyTorch and the rest (the error is above)."; rm -rf "$venv"; exit 1
  fi
  packages_installed && ok "PyTorch and the rest installed" || { bad "They didn't install properly."; exit 1; }
fi
if [[ "$(cat "$src/COMMIT" 2>/dev/null)" == "$MATANYONE2_COMMIT" && -f "$src/matanyone2/inference/inference_core.py" ]]; then
  ok "MatAnyone 2's code is in .matting/src"
else
  say "Downloading MatAnyone 2's code (commit ${MATANYONE2_COMMIT:0:7})…"
  rm -rf "$src" "$matting/src.tar.gz"
  mkdir -p "$src"
  if ! curl -fsSL -o "$matting/src.tar.gz" "https://github.com/pq-yang/MatAnyone2/archive/$MATANYONE2_COMMIT.tar.gz" || ! tar -xzf "$matting/src.tar.gz" -C "$src" --strip-components 1; then
    bad "Couldn't download MatAnyone 2's code."; rm -rf "$src" "$matting/src.tar.gz"; exit 1
  fi
  rm -f "$matting/src.tar.gz"
  echo "$MATANYONE2_COMMIT" > "$src/COMMIT"
  ok "MatAnyone 2's code downloaded (its licence: .matting/src/LICENSE.txt)"
fi

sam_src="$matting/sam2"
if [[ "$(cat "$sam_src/COMMIT" 2>/dev/null)" == "$SAM2_COMMIT" && -f "$sam_src/sam2/build_sam.py" ]]; then
  ok "SAM 2.1's code is in .matting/sam2"
else
  say "Downloading SAM 2.1's code (commit ${SAM2_COMMIT:0:7})…"
  rm -rf "$sam_src" "$matting/sam2.tar.gz"
  mkdir -p "$sam_src"
  if ! curl -fsSL -o "$matting/sam2.tar.gz" "https://github.com/facebookresearch/sam2/archive/$SAM2_COMMIT.tar.gz" || ! tar -xzf "$matting/sam2.tar.gz" -C "$sam_src" --strip-components 1; then
    bad "Couldn't download SAM 2.1's code."; rm -rf "$sam_src" "$matting/sam2.tar.gz"; exit 1
  fi
  rm -f "$matting/sam2.tar.gz"
  # Only its Python and configs are needed (no CUDA extension on a Mac).
  rm -rf "$sam_src/demo" "$sam_src/notebooks" "$sam_src/training" "$sam_src/assets"
  echo "$SAM2_COMMIT" > "$sam_src/COMMIT"
  ok "SAM 2.1's code downloaded (Apache-2.0: .matting/sam2/LICENSE)"
fi
sam_model="$matting/models/sam2.1_hiera_small.pt"
size_of() { stat -f %z "$1" 2>/dev/null || echo 0; }
sam_good() { [[ -s "$1" ]] && { [[ -z "$SAM_SHA256" ]] || [[ "$(shasum -a 256 "$1" | cut -d' ' -f1)" == "$SAM_SHA256" ]]; } && { [[ -z "$SAM_SIZE" ]] || [[ "$(size_of "$1")" == "$SAM_SIZE" ]]; }; }
if sam_good "$sam_model"; then
  ok "The SAM 2.1 model is downloaded"
else
  say "Downloading the SAM 2.1 small model (184 MB)…"
  mkdir -p "$matting/models"
  if ! curl -fL --progress-bar -o "$sam_model.part" "$SAM_URL"; then bad "The download failed (above)."; rm -f "$sam_model.part"; exit 1; fi
  if ! sam_good "$sam_model.part"; then bad "The SAM 2.1 model downloaded isn't the right file."; rm -f "$sam_model.part"; exit 1; fi
  mv "$sam_model.part" "$sam_model" && ok "Downloaded ($(size_of "$sam_model") bytes, SHA-256 $(shasum -a 256 "$sam_model" | cut -d' ' -f1))"
fi

model="$matting/models/matanyone2.pth"
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
if [[ -s "$model" && "$(sha "$model")" == "$MODEL_SHA256" ]]; then
  ok "The MatAnyone 2 model is downloaded and checked"
else
  say "Downloading the MatAnyone 2 model (141 MB)…"
  mkdir -p "$matting/models"
  if ! curl -fL --progress-bar -o "$model.part" "$MODEL_URL"; then bad "The download failed (above)."; rm -f "$model.part"; exit 1; fi
  if [[ "$(sha "$model.part")" != "$MODEL_SHA256" ]]; then bad "The model downloaded isn't the right file (its SHA-256 doesn't match)."; rm -f "$model.part"; exit 1; fi
  mv "$model.part" "$model" && ok "Downloaded and checked"
fi

say "Checking it runs on this Mac's GPU…"
if PYTORCH_ENABLE_MPS_FALLBACK=1 "$venv/bin/python" "$root/scripts/matting/check.py" "$model" "$sam_model"; then
  say "Ready. ginosa can make AI mattes with MatAnyone 2 (non-commercial use only: S-Lab License 1.0)."
else
  bad "MatAnyone 2 didn't run (above)."; exit 1
fi
