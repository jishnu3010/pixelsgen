"""PIXELSGEN Hugging Face ZeroGPU Space (Gradio SDK).

Deploy this file as ``app.py`` in a Hugging Face Space on ZeroGPU hardware
(``large`` = 48 GB VRAM / 50 GB disk). ZeroGPU supports the Gradio SDK with
``@spaces.GPU`` only; it does not run standalone FastAPI.

The Gradio API endpoint ``/call/infer`` accepts the JSON contract from
CONTRACTS.md §5 as ``{"data": [{ ... }]}`` and returns
``{"data": ["data:image/png;base64,..."]}``. When checkpoints or dependencies
are missing it raises a clear error — never fabricating images.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import traceback
from typing import Any

import gradio as gr

try:
    import spaces  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - local dev without ZeroGPU SDK
    spaces = None

try:
    from . import contract, engine  # when imported as `inference.zerogpu_app`
except ImportError:  # Hugging Face Space root (app.py imports zerogpu_app directly)
    import contract  # type: ignore[no-redef]
    import engine  # type: ignore[no-redef]

LOGGER = logging.getLogger("pixelsgen.zerogpu")


def _gpu_decorator(fn: Any) -> Any:
    """Apply @spaces.GPU when running on a ZeroGPU Space; no-op locally."""
    if spaces is not None and hasattr(spaces, "GPU"):
        return spaces.GPU(duration=int(os.environ.get("ZEROGPU_DURATION", "60")))(fn)
    return fn


@_gpu_decorator
def infer(payload: Any) -> str:
    """GPU inference entry point. Returns a PNG data URI for Gradio's Textbox."""
    try:
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except ValueError as exc:
                raise contract.InvalidInputError("payload must be a JSON object or dict.") from exc
        if not isinstance(payload, dict):
            raise contract.InvalidInputError("payload must be a JSON object or dict.")

        operation = str(payload.get("operation") or "")
        prompt = str(payload.get("prompt") or "")
        negative_prompt = payload.get("negative_prompt") or payload.get("negativePrompt")
        image_b64 = payload.get("image_b64") or payload.get("image")
        mask_b64 = payload.get("mask_b64") or payload.get("mask")
        width = int(payload.get("width") or 1024)
        height = int(payload.get("height") or 1024)
        steps = payload.get("steps")
        seed = payload.get("seed")

        results = engine.infer(
            operation=operation,
            prompt=prompt,
            negative_prompt=negative_prompt,
            image_b64=image_b64,
            mask_b64=mask_b64,
            width=max(64, min(2048, width)),
            height=max(64, min(2048, height)),
            steps=int(steps) if steps is not None else None,
            seed=int(seed) if seed is not None else None,
        )
        if not results:
            raise RuntimeError("Inference returned no images.")
        raw, mime = results[0]
        if mime != "image/png" or not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            raise RuntimeError("Inference returned an invalid PNG.")
        return f"data:image/png;base64,{base64.b64encode(raw).decode('ascii')}"
    except (contract.InvalidInputError, contract.ModelUnavailableError, ValueError):
        raise
    except Exception as exc:  # noqa: BLE001
        LOGGER.error("Inference failure: %s\n%s", exc, traceback.format_exc())
        raise RuntimeError("Inference failed; check Space logs and model availability.") from exc


demo = gr.Interface(
    fn=infer,
    inputs=gr.JSON(label="Contract payload (CONTRACTS.md §5)"),
    outputs=gr.Textbox(label="PNG data URI"),
    title="PIXELSGEN Inference (ZeroGPU)",
    description="Real pretrained models only; missing checkpoints return an explicit error.",
    api_name="infer",
    allow_flagging="never",
)

if __name__ == "__main__":
    demo.launch(server_name="0.0.0.0", server_port=int(os.environ.get("PORT", "7860")))
