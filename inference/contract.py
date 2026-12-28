"""Shared contract for PIXELSGEN inference workers (FastAPI and Gradio ZeroGPU).

Every backend exposes ``infer(...)`` with this exact signature and returns a
list of ``(image_bytes, mime_type)`` tuples. No placeholder or fabricated images
are ever produced: missing checkpoints raise ``ModelUnavailableError``.
"""

from __future__ import annotations

import base64
import binascii
import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = Path(__file__).resolve().parent / "model_manifest.json"

CANONICAL_OPERATIONS = (
    "text-to-image",
    "image-to-image",
    "inpaint",
    "background-remove",
    "upscale",
    "restore",
    "face-enhance",
)

OPERATION_ALIASES: dict[str, str] = {
    "text_to_image": "text-to-image",
    "text2image": "text-to-image",
    "txt2img": "text-to-image",
    "image_to_image": "image-to-image",
    "img2img": "image-to-image",
    "edit": "image-to-image",
    "inpainting": "inpaint",
    "background_removal": "background-remove",
    "background-removal": "background-remove",
    "background_remove": "background-remove",
    "remove-background": "background-remove",
    "matting": "background-remove",
    "super-resolution": "upscale",
    "super_resolution": "upscale",
    "upscaling": "upscale",
    "face-restoration": "face-enhance",
    "face_restore": "face-enhance",
}


class ModelUnavailableError(RuntimeError):
    """Raised when the requested model/checkpoint/dependency is not installed."""


class InvalidInputError(ValueError):
    """Raised for malformed base64 images or unsupported operations."""


def canonical_operation(operation: str) -> str:
    key = (operation or "").strip().lower()
    result = OPERATION_ALIASES.get(key, key)
    if result not in CANONICAL_OPERATIONS:
        raise InvalidInputError(f"Unsupported operation: {operation!r}")
    return result


def load_manifest() -> dict[str, Any]:
    with MANIFEST_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def manifest_models() -> dict[str, dict[str, Any]]:
    return {m["id"]: m for m in load_manifest()["models"]}


def decode_b64_image(value: str | None, label: str = "image") -> bytes | None:
    """Decode a plain base64 string or a data URI; returns raw image bytes."""
    if not value:
        return None
    if not isinstance(value, str):
        raise InvalidInputError(f"{label} must be a base64 string.")
    raw = value.strip()
    if raw.startswith("data:") and "," in raw:
        header, raw = raw.split(",", 1)
        if ";base64" not in header:
            raise InvalidInputError(f"{label} data URI is not base64-encoded.")
    try:
        decoded = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidInputError(f"{label} is not valid base64.") from exc
    if not decoded:
        raise InvalidInputError(f"{label} is empty.")
    return decoded


def encode_b64_image(data: bytes, mime: str = "image/png") -> str:
    if mime == "image/png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise InvalidInputError("Engine output is not a valid PNG.")
    return base64.b64encode(data).decode("ascii")


def checkpoint_path(model_id: str) -> Path:
    spec = manifest_models().get(model_id)
    if spec is None:
        raise ModelUnavailableError(f"Unknown model id: {model_id}")
    return ROOT / spec["checkpoint_path"]


def checkpoint_available(model_id: str) -> bool:
    try:
        return checkpoint_path(model_id).exists()
    except ModelUnavailableError:
        return False


def require_checkpoint(model_id: str) -> Path:
    path = checkpoint_path(model_id)
    if not path.exists():
        raise ModelUnavailableError(
            f"Checkpoint for {model_id!r} is missing at {spec_path_label(model_id)}. "
            "Run `python -m inference.download_models --only <id>` on an authorized GPU host."
        )
    return path


def spec_path_label(model_id: str) -> str:
    spec = manifest_models().get(model_id)
    return spec["checkpoint_path"] if spec else "<unknown>"


def normalize_prompt(prompt: str | None) -> str:
    text = re.sub(r"\s+", " ", (prompt or "").strip())
    return text[:4000]


# Canonical contract signature (implemented in inference/engine.py).
def infer(
    operation: str,
    prompt: str = "",
    negative_prompt: str | None = None,
    image_b64: str | None = None,
    mask_b64: str | None = None,
    width: int = 1024,
    height: int = 1024,
    steps: int | None = None,
    seed: int | None = None,
) -> list[tuple[bytes, str]]:
    raise NotImplementedError("Use inference.engine.infer for live inference.")
