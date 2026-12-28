#!/usr/bin/env python3
"""Optional real-inference verification harness for PIXELSGEN.

Only runs when BOTH conditions hold:
  1. INFERENCE_URL points to a reachable inference worker implementing POST /infer.
  2. Real model checkpoints are present on disk under CHECKPOINTS_DIR (default:
     <project root>/checkpoints), or the operator explicitly sets
     PIXELSGEN_REAL_CHECKPOINTS=1 to assert that the worker has real checkpoints.

Otherwise prints SKIPPED with the exact reason and exits 0. It NEVER reports
success without validating real PNG bytes and dimensions returned by /infer.
"""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PNG_SIG = b"\x89PNG\r\n\x1a\n"
CHECKPOINT_EXTENSIONS = {".safetensors", ".bin", ".pt", ".pth", ".onnx", ".ckpt"}
WIDTH, HEIGHT, STEPS, SEED = 128, 128, 2, 42


def skip(reason: str) -> None:
    print(f"SKIPPED: {reason}")
    sys.exit(0)


def fail(reason: str) -> None:
    print(f"FAILED: {reason}")
    sys.exit(1)


def find_checkpoints(directory: Path) -> list[Path]:
    if not directory.is_dir():
        return []
    found: list[Path] = []
    for p in directory.rglob("*"):
        if p.is_file() and p.suffix.lower() in CHECKPOINT_EXTENSIONS and p.stat().st_size > 0:
            found.append(p)
        elif p.is_file() and p.name == "model_index.json" and p.stat().st_size > 0:
            found.append(p)
    return found


def http_json(url: str, payload: dict | None, timeout: float) -> dict:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method="GET" if payload is None else "POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> None:
    base = os.environ.get("INFERENCE_URL", "").strip().rstrip("/")
    if not base:
        skip("INFERENCE_URL is not set (no running inference worker configured)")

    override = os.environ.get("PIXELSGEN_REAL_CHECKPOINTS", "").strip().lower()
    if override in {"0", "false", "no", "off"}:
        skip("PIXELSGEN_REAL_CHECKPOINTS explicitly disables real-inference verification")

    ckpt_dir = Path(os.environ.get("CHECKPOINTS_DIR", str(ROOT / "checkpoints"))).expanduser().resolve()
    checkpoints = find_checkpoints(ckpt_dir)
    if not checkpoints and override not in {"1", "true", "yes", "on"}:
        skip(
            f"no real model checkpoints found under {ckpt_dir} "
            f"(expected non-empty files with extensions {', '.join(sorted(CHECKPOINT_EXTENSIONS))} "
            "or model_index.json; set PIXELSGEN_REAL_CHECKPOINTS=1 only if the worker has real checkpoints elsewhere)"
        )

    try:
        http_json(f"{base}/health", None, timeout=8)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        skip(f"inference worker at {base}/health is not reachable ({type(exc).__name__}: {exc})")

    try:
        from PIL import Image  # type: ignore
    except ImportError as exc:
        skip(f"Pillow is not installed in this Python environment ({exc})")

    # Real synthetic input image (used for image-capable operations; harmless for text-to-image).
    img = Image.new("RGB", (64, 64), (240, 240, 240))
    for x in range(16, 48):
        for y in range(16, 48):
            img.putpixel((x, y), (40, 110, 220))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    image_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    payload = {
        "operation": "text-to-image",
        "prompt": "a simple blue square centered on a white background",
        "negativePrompt": "blur, noise, watermark",
        "width": WIDTH,
        "height": HEIGHT,
        "steps": STEPS,
        "seed": SEED,
        "image": image_b64,
        "imageMime": "image/png",
    }
    print(f"INFO: calling POST {base}/infer with operation={payload['operation']} {WIDTH}x{HEIGHT}, steps={STEPS}, seed={SEED}")
    print(f"INFO: checkpoints detected: {len(checkpoints)} under {ckpt_dir}")

    try:
        result = http_json(f"{base}/infer", payload, timeout=300)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        fail(f"POST {base}/infer raised {type(exc).__name__}: {exc}")

    images = result.get("images") if isinstance(result, dict) else None
    if not isinstance(images, list) or not images:
        fail(f"/infer returned no images (response keys: {list(result) if isinstance(result, dict) else type(result).__name__})")

    decoded = 0
    for idx, item in enumerate(images):
        b64 = item.get("base64") if isinstance(item, dict) else item
        if not isinstance(b64, str) or not b64:
            fail(f"image #{idx} lacks a base64 string")
        try:
            raw = base64.b64decode(b64, validate=True)
        except Exception as exc:
            fail(f"image #{idx} base64 decode failed: {exc}")
        if not raw.startswith(PNG_SIG):
            fail(f"image #{idx} does not start with PNG signature ({len(raw)} bytes)")
        try:
            with Image.open(io.BytesIO(raw)) as out:
                out.load()
                w, h = out.size
        except Exception as exc:
            fail(f"image #{idx} is not a valid decodable PNG: {exc}")
        if w != WIDTH or h != HEIGHT:
            fail(f"image #{idx} dimensions {w}x{h} do not match requested {WIDTH}x{HEIGHT}")
        decoded += 1
        print(f"INFO: image #{idx}: valid PNG {w}x{h}, {len(raw)} bytes")

    print(f"PASS: real inference returned {decoded} valid PNG image(s) at {WIDTH}x{HEIGHT}")


if __name__ == "__main__":
    main()
