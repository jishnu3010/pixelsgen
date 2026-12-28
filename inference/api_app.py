"""PIXELSGEN FastAPI inference worker.

Run from the project root::

    uvicorn inference.api_app:app --host 127.0.0.1 --port 8000

Accepts the JSON contract from ``CONTRACTS.md`` §5 and delegates to
``inference.engine.infer``.  No placeholder or fabricated images are ever
returned: missing engines/checkpoints produce structured 503 responses.
"""

from __future__ import annotations

import base64
import binascii
import hmac
import importlib
import json
import logging
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Callable

import anyio
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import AliasChoices, BaseModel, ConfigDict, Field, ValidationError, model_validator

try:
    from . import cv_engine
    _PACKAGE = __package__ or "inference"
except ImportError:  # pragma: no cover - direct script execution
    import cv_engine  # type: ignore[no-redef]
    _PACKAGE = ""

LOGGER = logging.getLogger("pixelsgen.inference")
MAX_BODY_BYTES = 25 * 1024 * 1024
MAX_IMAGE_BYTES = cv_engine.MAX_IMAGE_BYTES
MAX_IMAGES_PER_RESPONSE = 8

DEFAULT_OPERATIONS: tuple[str, ...] = (
    "text-to-image",
    "image-to-image",
    "inpaint",
    "background-remove",
    "upscale",
    "restore",
    "face-enhance",
)

# Accept common spelling variants and map them onto canonical contract operations.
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
    "remove_background": "background-remove",
    "matting": "background-remove",
    "super-resolution": "upscale",
    "super_resolution": "upscale",
    "upscaling": "upscale",
    "face-restoration": "face-enhance",
    "face_restore": "face-enhance",
    "restore-face": "face-enhance",
}

# Fallback registry mirrors src/lib/models.ts. These are NEVER marked available
# unless the corresponding checkpoint is actually on disk and an engine is loaded.
FALLBACK_CHECKPOINTS: tuple[tuple[str, str, str], ...] = (
    ("sdxl-base-1.0", "text-to-image", "checkpoints/sdxl-base-1.0"),
    ("qwen-image-edit", "inpaint", "checkpoints/qwen-image-edit"),
    ("birefnet", "background-remove", "checkpoints/birefnet"),
    ("realesrgan-x4plus", "upscale", "checkpoints/RealESRGAN_x4plus.pth"),
)

_PATH_RE = re.compile(r"(?:[A-Za-z]:\\|/)[^\s'\"<>]{3,}")
_URL_RE = re.compile(r"https?://\S+")


def _sanitize_error(exc: BaseException) -> str:
    """Keep worker errors informative but free of URLs, keys, and absolute paths."""
    text = str(exc).strip() or exc.__class__.__name__
    text = _URL_RE.sub("<url>", text)
    text = _PATH_RE.sub("<path>", text)
    text = " ".join(text.split())[:300]
    return text


def _error(status_code: int, message: str, code: str) -> JSONResponse:
    body = {"detail": message, "error": message, "code": code}
    return JSONResponse(status_code=status_code, content=body)


def _canonical_operation(value: str) -> str:
    key = value.strip().lower()
    return OPERATION_ALIASES.get(key, key)


class MaxBodySizeMiddleware:
    """Reject HTTP request bodies larger than ``max_bytes`` (including chunked bodies)."""

    def __init__(self, app: Callable, max_bytes: int = MAX_BODY_BYTES) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: dict, receive: Callable, send: Callable) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))
        content_length = headers.get(b"content-length")
        if content_length is not None:
            try:
                if int(content_length) > self.max_bytes:
                    await _error(
                        413,
                        f"Request body exceeds the {self.max_bytes // (1024 * 1024)} MB limit.",
                        "payload_too_large",
                    )(scope, receive, send)
                    return
            except ValueError:
                await _error(400, "Invalid Content-Length header.", "invalid_request")(scope, receive, send)
                return

        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            if message["type"] == "http.request":
                body.extend(message.get("body", b""))
                if len(body) > self.max_bytes:
                    await _error(
                        413,
                        f"Request body exceeds the {self.max_bytes // (1024 * 1024)} MB limit.",
                        "payload_too_large",
                    )(scope, receive, send)
                    return
                if not message.get("more_body", False):
                    break

        consumed = False

        async def replay_receive() -> dict:
            nonlocal consumed
            if not consumed:
                consumed = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)


class InferRequest(BaseModel):
    """Both camelCase (HTTP contract) and snake_case (Python contract) are accepted."""

    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    operation: str
    prompt: str = ""
    negative_prompt: str | None = Field(
        default=None,
        validation_alias=AliasChoices("negativePrompt", "negative_prompt"),
    )
    image: str | None = Field(
        default=None,
        validation_alias=AliasChoices("image", "image_b64", "imageBase64", "imageB64"),
    )
    mask: str | None = Field(
        default=None,
        validation_alias=AliasChoices("mask", "mask_b64", "maskBase64", "maskB64"),
    )
    width: int = Field(default=1024, ge=64, le=cv_engine.MAX_DIMENSION)
    height: int = Field(default=1024, ge=64, le=cv_engine.MAX_DIMENSION)
    steps: int | None = Field(default=None, ge=1, le=150)
    seed: int | None = Field(default=None, ge=-(2**31), le=2**63 - 1)

    @model_validator(mode="before")
    @classmethod
    def _normalise_aliases(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        raw = dict(data)
        # Accept size: "1024x1024" when width/height are omitted.
        if "width" not in raw and "height" not in raw and isinstance(raw.get("size"), str):
            match = re.fullmatch(r"\s*(\d+)\s*[xX×]\s*(\d+)\s*", raw["size"])
            if match:
                raw["width"] = int(match.group(1))
                raw["height"] = int(match.group(2))
        for key in ("image", "mask"):
            value = raw.get(key)
            if isinstance(value, str):
                raw[key] = value.strip()
        return raw


def _check_api_key(request: Request) -> bool:
    expected = os.environ.get("INFERENCE_API_KEY")
    if not expected:
        return True
    candidates = [
        request.headers.get("INFERENCE_API_KEY"),
        request.headers.get("x-api-key"),
    ]
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        candidates.append(auth[7:].strip())
    return any(value is not None and hmac.compare_digest(value, expected) for value in candidates)


def _clean_image_b64(value: str | None, label: str) -> str | None:
    """Validate base64 image payload size and decodability; return canonical base64."""
    if value is None:
        return None
    if not isinstance(value, str) or not value:
        raise cv_engine.CVError(f"{label} must be a non-empty base64 string.")
    compact = value.strip()
    if compact.startswith("data:"):
        if ";base64," not in compact:
            raise cv_engine.CVError(f"{label} data URI is not base64-encoded.")
        compact = compact.split(";base64,", 1)[1]
    compact = "".join(compact.split())
    # 4/3 expansion plus padding / data-URI overhead allowance.
    if len(compact) > (MAX_IMAGE_BYTES * 4) // 3 + 256:
        raise cv_engine.CVError(f"{label} exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.")
    try:
        raw = base64.b64decode(compact, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise cv_engine.CVError(f"{label} is not valid base64.") from exc
    cv_engine.decode_b64_image(raw, max_bytes=MAX_IMAGE_BYTES)
    return base64.b64encode(raw).decode("ascii")


def _load_engine() -> Any:
    """Import ``inference.engine`` lazily so /health works without installed weights."""
    names = [f"{_PACKAGE}.engine", "inference.engine"] if _PACKAGE else ["engine", "inference.engine"]
    last_error: Exception | None = None
    for name in dict.fromkeys(names):
        try:
            module = importlib.import_module(name)
            if hasattr(module, "infer"):
                return module
            last_error = AttributeError(f"{name} does not expose infer().")
        except Exception as exc:  # noqa: BLE001 - report cleanly as 503
            last_error = exc
    reason = _sanitize_error(last_error) if last_error else "inference.engine is missing."
    raise RuntimeError(f"Inference engine unavailable: {reason}")


def _manifest_from_module(module: Any) -> dict[str, Any] | None:
    result: dict[str, Any] = {}
    for name in ("MANIFEST", "get_manifest", "load_manifest", "MODELS", "MODEL_MANIFEST", "AVAILABLE_MODELS", "LOADED_MODELS"):
        value = getattr(module, name, None)
        if callable(value):
            try:
                value = value()
            except Exception:  # noqa: BLE001
                continue
        if isinstance(value, dict):
            for key in ("models", "available_models", "loaded_models", "registry"):
                if key in value and "models" not in result:
                    result["models"] = value[key]
            if "operations" in value and "operations" not in result:
                result["operations"] = value["operations"]
            if "supported_operations" in value and "operations" not in result:
                result["operations"] = value["supported_operations"]
        elif isinstance(value, (list, tuple)) and "models" not in result:
            result["models"] = list(value)
    if result:
        return result
    models = getattr(module, "AVAILABLE_MODELS", None) or getattr(module, "LOADED_MODELS", None)
    if callable(models):
        try:
            models = models()
        except Exception:  # noqa: BLE001
            models = None
    operations = getattr(module, "SUPPORTED_OPERATIONS", None) or getattr(module, "OPERATIONS", None)
    if callable(operations):
        try:
            operations = operations()
        except Exception:  # noqa: BLE001
            operations = None
    result: dict[str, Any] = {}
    if models is not None:
        result["models"] = models
    if operations is not None:
        result["operations"] = operations
    return result or None


def _normalise_models(models: Any) -> list[dict[str, Any]]:
    if models is None:
        return []
    if isinstance(models, dict):
        items = [
            {"id": key, **value} if isinstance(value, dict) else {"id": key, "available": bool(value)}
            for key, value in models.items()
        ]
    elif isinstance(models, (list, tuple)):
        items = []
        for entry in models:
            if isinstance(entry, dict):
                items.append(dict(entry))
            else:
                items.append({"id": str(entry), "available": True})
    else:
        return []

    normalised: list[dict[str, Any]] = []
    for item in items:
        if "available" not in item and "loaded" in item:
            item["available"] = bool(item["loaded"])
        if "available" not in item and "ready" in item:
            item["available"] = bool(item["ready"])
        normalised.append(item)
    return normalised


_MANIFEST_CACHE: dict[str, Any] = {}
_MANIFEST_CACHE_AT = 0.0


def load_manifest() -> dict[str, Any]:
    """Load model/operation availability from a manifest file, module, contract, or engine."""
    global _MANIFEST_CACHE, _MANIFEST_CACHE_AT
    now = time.monotonic()
    if _MANIFEST_CACHE and now - _MANIFEST_CACHE_AT < 15:
        return _MANIFEST_CACHE
    manifest = _load_manifest_uncached()
    _MANIFEST_CACHE = manifest
    _MANIFEST_CACHE_AT = now
    return manifest


def _load_manifest_uncached() -> dict[str, Any]:
    sources: list[tuple[str, Any]] = []
    root = Path(__file__).resolve().parent
    project_root = root.parent

    for directory in (root, project_root):
        for filename in ("model_manifest.json", "inference_manifest.json", "manifest.json", "models.json"):
            candidate = directory / filename
            if candidate.is_file():
                try:
                    sources.append((str(candidate), json.loads(candidate.read_text(encoding="utf-8"))))
                except (OSError, ValueError) as exc:
                    LOGGER.warning("Could not read manifest %s: %s", candidate, exc)

    for module_name in ("inference.manifest", "inference.contract", "inference.engine"):
        try:
            module = importlib.import_module(module_name)
        except Exception:  # noqa: BLE001
            continue
        parsed = _manifest_from_module(module)
        if parsed is not None:
            sources.append((module_name, parsed))

    # Check for a python manifest module (without importing engine unnecessarily).
    manifest_module_path = root / "manifest.py"
    if manifest_module_path.is_file():
        try:
            module = importlib.import_module(f"{_PACKAGE}.manifest" if _PACKAGE else "manifest")
            parsed = _manifest_from_module(module)
            if parsed is not None:
                sources.append((str(manifest_module_path), parsed))
        except Exception as exc:  # noqa: BLE001
            LOGGER.warning("Could not import python manifest: %s", _sanitize_error(exc))

    operations = list(DEFAULT_OPERATIONS)
    for source, payload in sources:
        raw_ops = payload.get("operations") if isinstance(payload, dict) else None
        if raw_ops:
            operations = [str(op) for op in raw_ops]
            break

    for source, payload in sources:
        raw_models = payload.get("models") if isinstance(payload, dict) else payload
        if isinstance(payload, dict) and "models" not in payload:
            continue
        models = _normalise_models(raw_models)
        if models:
            return {"models": models, "operations": operations, "source": source}

    # Honest fallback: report registry entries as unavailable unless checkpoints exist.
    fallback = []
    for model_id, operation, checkpoint in FALLBACK_CHECKPOINTS:
        exists = (project_root / checkpoint).exists()
        fallback.append(
            {
                "id": model_id,
                "operation": operation,
                "available": False,
                "loaded": False,
                "checkpoint": checkpoint,
                "reason": "Checkpoint present but no engine loaded." if exists else f"Checkpoint not found at {checkpoint}.",
            }
        )
    return {"models": fallback, "operations": operations, "source": "builtin-registry"}


def _dependency_status() -> dict[str, Any]:
    import fastapi
    import numpy
    import PIL

    deps: dict[str, Any] = {
        "python": sys.version.split()[0],
        "fastapi": {"available": True, "version": fastapi.__version__},
        "pillow": {"available": True, "version": PIL.__version__},
        "numpy": {"available": True, "version": numpy.__version__},
    }
    for name in ("torch", "diffusers", "transformers", "safetensors", "cv2", "onnxruntime"):
        try:
            module = importlib.import_module(name)
            deps[name] = {"available": True, "version": getattr(module, "__version__", "installed")}
        except Exception as exc:  # noqa: BLE001
            deps[name] = {"available": False, "reason": _sanitize_error(exc)}
    return deps


_DEPS_CACHE: dict[str, Any] = {}
_DEPS_CACHE_AT = 0.0


def _cached_dependencies() -> dict[str, Any]:
    global _DEPS_CACHE, _DEPS_CACHE_AT
    now = time.monotonic()
    if not _DEPS_CACHE or now - _DEPS_CACHE_AT > 30:
        _DEPS_CACHE = _dependency_status()
        _DEPS_CACHE_AT = now
    return _DEPS_CACHE


def _loaded_models(engine: Any | None) -> list[str]:
    if engine is None:
        return []
    for attr in ("get_loaded_models", "loaded_models", "LOADED_MODELS"):
        value = getattr(engine, attr, None)
        if callable(value):
            try:
                value = value()
            except Exception:  # noqa: BLE001
                continue
        if isinstance(value, (list, tuple, set)):
            return [str(item) for item in value]
        if isinstance(value, dict):
            return [str(key) for key, flag in value.items() if flag]
    return []


app = FastAPI(title="PIXELSGEN Inference Worker", version="1.0.0")
app.add_middleware(MaxBodySizeMiddleware, max_bytes=MAX_BODY_BYTES)


@app.get("/health")
async def health() -> JSONResponse:
    manifest = load_manifest()
    engine: Any = None
    engine_reason = "ready"
    try:
        engine = _load_engine()
    except Exception as exc:  # noqa: BLE001
        engine_reason = _sanitize_error(exc)

    return JSONResponse(
        status_code=200,
        content={
            "status": "ok",
            "service": "pixelsgen-inference",
            "engine": {"available": engine is not None, "reason": engine_reason},
            "loaded_models": _loaded_models(engine),
            "models": manifest["models"],
            "operations": manifest["operations"],
            "dependencies": _cached_dependencies(),
            "api_key_required": bool(os.environ.get("INFERENCE_API_KEY")),
            "manifest_source": manifest["source"],
            "limits": {
                "max_body_bytes": MAX_BODY_BYTES,
                "max_image_bytes": MAX_IMAGE_BYTES,
                "max_dimension": cv_engine.MAX_DIMENSION,
                "max_pixels": cv_engine.MAX_PIXELS,
            },
        },
    )


@app.post("/infer")
async def infer(request: Request) -> JSONResponse:
    if not _check_api_key(request):
        return _error(401, "Invalid or missing inference API key.", "unauthorized")

    try:
        payload = await request.json()
    except (ValueError, UnicodeDecodeError) as exc:
        return _error(400, f"Invalid JSON body: {_sanitize_error(exc)}", "invalid_request")

    try:
        req = InferRequest.model_validate(payload)
    except ValidationError as exc:
        return _error(400, f"Invalid request: {_sanitize_error(exc)}", "invalid_request")

    operation = _canonical_operation(req.operation)
    known_operations = set(load_manifest()["operations"]) | set(DEFAULT_OPERATIONS)
    if operation not in known_operations:
        return _error(400, f"Unsupported operation: {req.operation!r}.", "invalid_operation")

    if req.width * req.height > cv_engine.MAX_PIXELS:
        return _error(400, f"Requested size {req.width}x{req.height} exceeds the pixel limit.", "invalid_request")

    try:
        image_b64 = _clean_image_b64(req.image, "image")
        mask_b64 = _clean_image_b64(req.mask, "mask")
    except cv_engine.CVError as exc:
        return _error(400, _sanitize_error(exc), "invalid_image")

    try:
        engine = _load_engine()
    except RuntimeError as exc:
        return _error(503, _sanitize_error(exc), "engine_unavailable")

    kwargs = {
        "operation": operation,
        "prompt": req.prompt,
        "negative_prompt": req.negative_prompt,
        "image_b64": image_b64,
        "mask_b64": mask_b64,
        "width": req.width,
        "height": req.height,
        "steps": req.steps,
        "seed": req.seed,
    }
    try:
        results = await anyio.to_thread.run_sync(lambda: engine.infer(**kwargs))
    except Exception as exc:  # noqa: BLE001
        LOGGER.exception("Inference failed for operation=%s", operation)
        is_client_error = isinstance(exc, (ValueError, TypeError, cv_engine.CVError))
        status = 400 if is_client_error else 503
        code = "invalid_request" if is_client_error else "inference_failed"
        return _error(status, _sanitize_error(exc), code)

    images: list[dict[str, str]] = []
    total_bytes = 0
    try:
        for entry in (results or [])[:MAX_IMAGES_PER_RESPONSE]:
            if isinstance(entry, dict):
                raw, declared_mime = entry.get("base64") or entry.get("bytes"), entry.get("mime", "image/png")
                if isinstance(raw, str):
                    raw = base64.b64decode(raw, validate=True)
            else:
                raw, declared_mime = entry
            info = cv_engine.validate_output_image(raw)
            total_bytes += len(raw)
            if total_bytes > MAX_BODY_BYTES:
                return _error(503, "Inference output exceeds the response size limit.", "output_too_large")
            images.append(
                {
                    "base64": base64.b64encode(raw).decode("ascii"),
                    "mime": info["mime"],
                }
            )
    except (cv_engine.CVError, ValueError, TypeError, KeyError, binascii.Error) as exc:
        LOGGER.exception("Invalid output from inference engine")
        return _error(503, f"Inference engine returned an invalid image: {_sanitize_error(exc)}", "invalid_output")

    if not images:
        return _error(503, "Inference engine returned no image.", "empty_result")
    return JSONResponse(status_code=200, content={"images": images})
