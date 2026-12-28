"""Real pretrained inference engine for PIXELSGEN.

Models are loaded lazily on first use and cached in-process. Missing checkpoints
or optional dependencies raise ``ModelUnavailableError`` — the engine NEVER
returns placeholder or synthesized images.

Operations -> checkpoints:
  text-to-image, image-to-image  -> sdxl-base-1.0 (diffusers StableDiffusionXLPipeline)
  image-to-image, inpaint        -> qwen-image-edit (diffusers QwenImageEditPipeline)
  background-remove              -> birefnet (Transformers + custom code, exact pinned revision)
  upscale, restore               -> realesrgan-x4plus (PyTorch RRDBNet)
  face-enhance                   -> unsupported (GFPGAN excluded for licensing)
"""

from __future__ import annotations

import io
import logging
from typing import Any

try:
    from . import contract, cv_engine
except ImportError:  # flat Hugging Face Space root
    import contract  # type: ignore[no-redef]
    import cv_engine  # type: ignore[no-redef]

LOGGER = logging.getLogger("pixelsgen.engine")

MODEL_FOR_OPERATION: dict[str, tuple[str, ...]] = {
    "text-to-image": ("sdxl-base-1.0",),
    "image-to-image": ("qwen-image-edit", "sdxl-base-1.0"),
    "inpaint": ("qwen-image-edit",),
    "background-remove": ("birefnet",),
    "upscale": ("realesrgan-x4plus",),
    "restore": ("realesrgan-x4plus",),
    "face-enhance": (),
}

_CACHE: dict[str, Any] = {}


def _device() -> str:
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


def _require_module(name: str) -> Any:
    import importlib

    try:
        return importlib.import_module(name)
    except Exception as exc:  # noqa: BLE001
        raise contract.ModelUnavailableError(
            f"Required Python dependency '{name}' is not installed in this inference environment: {exc}"
        ) from exc


def available_models() -> dict[str, bool]:
    return {mid: contract.checkpoint_available(mid) for mid in contract.manifest_models()}


def loaded_models() -> list[str]:
    return sorted(_CACHE.keys())


# ---------------------------------------------------------------------------
# Real-ESRGAN x4plus — pure PyTorch RRDBNet (verified against official .pth)
# ---------------------------------------------------------------------------

class _ResidualDenseBlock(torch.nn.Module):  # type: ignore[name-defined]
    def __init__(self, nf: int = 64, gc: int = 32) -> None:
        super().__init__()
        self.conv1 = torch.nn.Conv2d(nf, gc, 3, 1, 1, bias=True)
        self.conv2 = torch.nn.Conv2d(nf + gc, gc, 3, 1, 1, bias=True)
        self.conv3 = torch.nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1, bias=True)
        self.conv4 = torch.nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1, bias=True)
        self.conv5 = torch.nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1, bias=True)
        self.lrelu = torch.nn.LeakyReLU(negative_slope=0.2, inplace=True)

    def forward(self, x: Any) -> Any:
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class _RRDB(torch.nn.Module):  # type: ignore[name-defined]
    def __init__(self, nf: int = 64, gc: int = 32) -> None:
        super().__init__()
        self.rdb1 = _ResidualDenseBlock(nf, gc)
        self.rdb2 = _ResidualDenseBlock(nf, gc)
        self.rdb3 = _ResidualDenseBlock(nf, gc)

    def forward(self, x: Any) -> Any:
        out = self.rdb1(x)
        out = self.rdb2(out)
        out = self.rdb3(out)
        return out * 0.2 + x


class _RRDBNet(torch.nn.Module):  # type: ignore[name-defined]
    """Key names match official RealESRGAN_x4plus.pth (`params_ema`)."""

    def __init__(self, in_nc: int = 3, out_nc: int = 3, nf: int = 64, nb: int = 23, gc: int = 32) -> None:
        super().__init__()
        self.conv_first = torch.nn.Conv2d(in_nc, nf, 3, 1, 1, bias=True)
        self.body = torch.nn.Sequential(*[_RRDB(nf, gc) for _ in range(nb)])
        self.conv_body = torch.nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        self.conv_up1 = torch.nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        self.conv_up2 = torch.nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        self.conv_hr = torch.nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        self.conv_last = torch.nn.Conv2d(nf, out_nc, 3, 1, 1, bias=True)
        self.lrelu = torch.nn.LeakyReLU(negative_slope=0.2, inplace=True)

    def forward(self, x: Any) -> Any:
        fea = self.conv_first(x)
        fea = fea + self.conv_body(self.body(fea))
        fea = self.lrelu(self.conv_up1(torch.nn.functional.interpolate(fea, scale_factor=2, mode="nearest")))
        fea = self.lrelu(self.conv_up2(torch.nn.functional.interpolate(fea, scale_factor=2, mode="nearest")))
        return self.conv_last(self.lrelu(self.conv_hr(fea)))


def _load_realesrgan() -> Any:
    if "realesrgan-x4plus" in _CACHE:
        return _CACHE["realesrgan-x4plus"]
    torch = _require_module("torch")
    ckpt = contract.require_checkpoint("realesrgan-x4plus")
    payload = torch.load(str(ckpt), map_location="cpu", weights_only=True)
    state = payload.get("params_ema") or payload.get("params") or payload
    model = _RRDBNet()
    model.load_state_dict(state, strict=True)
    model.eval().to(_device())
    _CACHE["realesrgan-x4plus"] = model
    return model


def _run_realesrgan(image_bytes: bytes) -> bytes:
    import numpy as np
    from PIL import Image

    torch = _require_module("torch")
    model = _load_realesrgan()
    img = cv_engine.exif_transpose(Image.open(io.BytesIO(image_bytes))).convert("RGB")
    # Guard against excessive memory use: cap input to 1024x1024 (output 4096x4096).
    img = cv_engine.fit_to_size(img, 1024, 1024, mode="contain")
    arr = np.asarray(img, dtype=np.float32) / 255.0
    x = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).to(_device())
    with torch.no_grad():
        y = model(x)
    out = y.squeeze(0).permute(1, 2, 0).clamp(0, 1).detach().cpu().numpy()
    out_img = Image.fromarray((out * 255.0).round().astype(np.uint8), mode="RGB")
    buf = io.BytesIO()
    out_img.save(buf, format="PNG")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# BiRefNet — RGBA alpha matting
# ---------------------------------------------------------------------------

def _load_birefnet() -> tuple[Any, Any]:
    if "birefnet" in _CACHE:
        return _CACHE["birefnet"]
    torch = _require_module("torch")
    transformers = _require_module("transformers")
    spec = contract.manifest_models()["birefnet"]
    path = contract.require_checkpoint("birefnet")
    try:
        model = transformers.AutoModelForImageSegmentation.from_pretrained(
            str(path), trust_remote_code=True, revision=spec["revision"]
        )
    except TypeError:  # local directory has no git revision
        model = transformers.AutoModelForImageSegmentation.from_pretrained(str(path), trust_remote_code=True)
    model.to(_device()).eval()
    _CACHE["birefnet"] = (model, transformers)
    return model, transformers


def _run_birefnet(image_bytes: bytes) -> bytes:
    import numpy as np
    from PIL import Image

    torch = _require_module("torch")
    model, transformers = _load_birefnet()
    img = cv_engine.exif_transpose(Image.open(io.BytesIO(image_bytes))).convert("RGB")
    img = cv_engine.fit_to_size(img, 1024, 1024, mode="contain")
    transform = transformers.AutoImageProcessor.from_pretrained(str(contract.checkpoint_path("birefnet"))) if hasattr(transformers, "AutoImageProcessor") else None
    if transform is not None:
        inputs = transform(images=img, return_tensors="pt")
        pixel_values = inputs["pixel_values"].to(_device())
    else:
        # BiRefNet's reference preprocessing: resize 1024, normalize ImageNet mean/std.
        resized = img.resize((1024, 1024))
        arr = np.asarray(resized, dtype=np.float32) / 255.0
        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        arr = (arr - mean) / std
        pixel_values = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).to(_device())
    with torch.no_grad():
        pred = model(pixel_values)[-1].sigmoid()
    alpha = pred[0].squeeze().cpu().numpy()
    alpha_img = Image.fromarray((alpha * 255.0).clip(0, 255).astype(np.uint8), mode="L").resize(img.size)
    rgba = img.convert("RGBA")
    rgba.putalpha(alpha_img)
    buf = io.BytesIO()
    rgba.save(buf, format="PNG")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# SDXL base — text-to-image and image-to-image
# ---------------------------------------------------------------------------

def _load_sdxl(operation: str) -> Any:
    key = f"sdxl:{operation}"
    if key in _CACHE:
        return _CACHE[key]
    diffusers = _require_module("diffusers")
    torch = _require_module("torch")
    path = str(contract.require_checkpoint("sdxl-base-1.0"))
    cls = "StableDiffusionXLPipeline" if operation == "text-to-image" else "StableDiffusionXLImg2ImgPipeline"
    pipe = getattr(diffusers, cls).from_pretrained(path, torch_dtype=torch.float16 if _device() == "cuda" else torch.float32)
    pipe = pipe.to(_device())
    _CACHE[key] = pipe
    return pipe


def _run_sdxl(operation: str, prompt: str, negative_prompt: str | None, image_bytes: bytes | None, width: int, height: int, steps: int | None, seed: int | None) -> bytes:
    from PIL import Image

    pipe = _load_sdxl(operation)
    generator = _require_module("torch").Generator(device=_device()).manual_seed(seed) if seed is not None else None
    kwargs: dict[str, Any] = {
        "prompt": prompt,
        "negative_prompt": negative_prompt or "",
        "width": max(64, min(1536, width)),
        "height": max(64, min(1536, height)),
        "num_inference_steps": steps or 25,
        "generator": generator,
    }
    if operation == "image-to-image":
        if not image_bytes:
            raise contract.InvalidInputError("image-to-image requires an input image.")
        kwargs["image"] = cv_engine.exif_transpose(Image.open(io.BytesIO(image_bytes))).convert("RGB")
        kwargs["strength"] = 0.65
    result = pipe(**kwargs)
    return cv_engine.validate_output_image(_to_png_bytes(result.images[0]))[0]


# ---------------------------------------------------------------------------
# Qwen-Image-Edit — instruction editing and masked inpainting
# ---------------------------------------------------------------------------

def _load_qwen() -> Any:
    if "qwen-image-edit" in _CACHE:
        return _CACHE["qwen-image-edit"]
    diffusers = _require_module("diffusers")
    torch = _require_module("torch")
    pipe = diffusers.QwenImageEditPipeline.from_pretrained(
        str(contract.require_checkpoint("qwen-image-edit")),
        torch_dtype=torch.bfloat16 if _device() == "cuda" else torch.float32,
    )
    pipe = pipe.to(_device())
    _CACHE["qwen-image-edit"] = pipe
    return pipe


def _run_qwen(prompt: str, image_bytes: bytes | None, mask_bytes: bytes | None, steps: int | None, seed: int | None) -> bytes:
    from PIL import Image

    if not image_bytes:
        raise contract.InvalidInputError("Qwen-Image-Edit requires an input image.")
    pipe = _load_qwen()
    torch = _require_module("torch")
    base = cv_engine.exif_transpose(Image.open(io.BytesIO(image_bytes))).convert("RGB")
    kwargs: dict[str, Any] = {
        "prompt": prompt,
        "image": base,
        "num_inference_steps": steps or 20,
        "true_cfg_scale": 4.0,
        "generator": torch.Generator(device=_device()).manual_seed(seed) if seed is not None else None,
    }
    if mask_bytes:
        # Compose an RGBA source where masked edit regions are transparent so the
        # edit model sees the exact area targeted by the user's painted mask.
        mask = Image.open(io.BytesIO(mask_bytes)).convert("L")
        if mask.size != base.size:
            mask = mask.resize(base.size)
        rgba = base.convert("RGBA")
        alpha = Image.eval(mask, lambda p: 0 if p > 127 else 255)
        rgba.putalpha(alpha)
        kwargs["image"] = rgba
    result = pipe(**kwargs)
    return cv_engine.validate_output_image(_to_png_bytes(result.images[0]))[0]


def _to_png_bytes(image: Any) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Public contract
# ---------------------------------------------------------------------------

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
    op = contract.canonical_operation(operation)
    clean_prompt = contract.normalize_prompt(prompt)
    image_bytes = contract.decode_b64_image(image_b64, "image")
    mask_bytes = contract.decode_b64_image(mask_b64, "mask")

    if op == "face-enhance":
        raise contract.ModelUnavailableError(
            "Face restoration is intentionally disabled: GFPGAN bundles non-commercial "
            "third-party components (see inference/LICENSES.md)."
        )

    if op == "background-remove":
        if not image_bytes:
            raise contract.InvalidInputError("background-remove requires an input image.")
        return [( _run_birefnet(image_bytes), "image/png" )]

    if op in ("upscale", "restore"):
        if not image_bytes:
            raise contract.InvalidInputError(f"{op} requires an input image.")
        return [( _run_realesrgan(image_bytes), "image/png" )]

    if op == "text-to-image":
        if not clean_prompt:
            raise contract.InvalidInputError("A prompt is required for text-to-image.")
        return [( _run_sdxl(op, clean_prompt, negative_prompt, None, width, height, steps, seed), "image/png" )]

    if op == "inpaint":
        if not image_bytes or not mask_bytes:
            raise contract.InvalidInputError("inpaint requires both an image and a mask.")
        return [( _run_qwen(clean_prompt, image_bytes, mask_bytes, steps, seed), "image/png" )]

    # image-to-image: try instruction edit model first, fall back to SDXL img2img.
    if not image_bytes:
        raise contract.InvalidInputError("image-to-image requires an input image.")
    errors: list[str] = []
    for model_id in MODEL_FOR_OPERATION[op]:
        try:
            if model_id == "qwen-image-edit":
                return [( _run_qwen(clean_prompt or "Edit this image as instructed.", image_bytes, mask_bytes, steps, seed), "image/png" )]
            if model_id == "sdxl-base-1.0":
                return [( _run_sdxl(op, clean_prompt or "Enhance this image", negative_prompt, image_bytes, width, height, steps, seed), "image/png" )]
        except contract.ModelUnavailableError as exc:
            errors.append(f"{model_id}: {exc}")
    raise contract.ModelUnavailableError("; ".join(errors) or "No image-to-image checkpoint is available.")
