"""Pure Pillow/NumPy computer-vision utilities for the PIXELSGEN inference worker.

All helpers operate on in-memory data only; no model weights or network calls are
used.  Byte limits mirror ``src/lib/security.ts`` (10 MB per image, 8192 px per
side, 40 MP total) so that the Python worker and the Next.js API agree.
"""

from __future__ import annotations

import base64
import binascii
import io
from typing import Iterable

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_DIMENSION = 8192
MAX_PIXELS = 40_000_000
MIN_DIMENSION = 1
MIN_OUTPUT_BYTES = 32

ALLOWED_INPUT_FORMATS = frozenset({"PNG", "JPEG", "WEBP", "GIF", "BMP", "TIFF"})
MAGIC_PNG = b"\x89PNG\r\n\x1a\n"
MAGIC_JPEG = b"\xff\xd8\xff"


class CVError(ValueError):
    """Raised when an image is malformed, unsafe, or exceeds configured limits."""


def _validate_size(size: tuple[int, int] | Iterable[int]) -> tuple[int, int]:
    try:
        w, h = (int(v) for v in size)
    except (TypeError, ValueError) as exc:
        raise CVError(f"Invalid image dimensions: {size!r}") from exc
    if w < MIN_DIMENSION or h < MIN_DIMENSION or w > MAX_DIMENSION or h > MAX_DIMENSION:
        raise CVError(f"Image dimensions {w}x{h} exceed allowed bounds (1..{MAX_DIMENSION}).")
    if w * h > MAX_PIXELS:
        raise CVError(f"Image has {w * h} pixels, exceeding the {MAX_PIXELS} pixel limit.")
    return w, h


def _check_decoded_size(image: Image.Image) -> Image.Image:
    _validate_size(image.size)
    return image


def detect_image_mime(data: bytes) -> str | None:
    """Return a MIME type from magic bytes, or ``None`` for unsupported content."""
    if data.startswith(MAGIC_PNG):
        return "image/png"
    if data.startswith(MAGIC_JPEG):
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def exif_transpose(image: Image.Image) -> Image.Image:
    """Apply EXIF orientation and strip stale orientation metadata.

    Returns a materialised copy so callers never hold an open file handle.
    """
    try:
        transposed = ImageOps.exif_transpose(image)
    except Exception:
        # Some images carry broken EXIF blocks; keep the pixels rather than failing.
        transposed = image.copy()
    result = transposed.copy()
    try:
        exif = result.getexif()
        if exif:
            # 274 = Orientation
            if 274 in exif:
                del exif[274]
            result.info["exif"] = exif.tobytes()
    except Exception:
        pass
    return _check_decoded_size(result)


def decode_b64_image(
    data: str | bytes | bytearray | memoryview | None,
    *,
    max_bytes: int = MAX_IMAGE_BYTES,
) -> Image.Image:
    """Decode a base64 (or data-URI, or raw bytes) image into a loaded RGBA Pillow image.

    Raises ``CVError`` on invalid base64, unsupported formats, decompression bombs,
    or payloads larger than ``max_bytes``.
    """
    if data is None:
        raise CVError("Missing image data.")

    if isinstance(data, (bytes, bytearray, memoryview)):
        raw = bytes(data)
    elif isinstance(data, str):
        text = data.strip()
        if not text:
            raise CVError("Empty image data.")
        if text.startswith("data:"):
            if ";base64," not in text:
                raise CVError("Data URI is not base64-encoded.")
            text = text.split(";base64,", 1)[1]
        # Accept base64 wrapped in newlines/spaces (common in JSON transports).
        compact = "".join(text.split())
        try:
            raw = base64.b64decode(compact, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise CVError("Invalid base64 image data.") from exc
    else:
        raise CVError(f"Unsupported image payload type: {type(data).__name__}")

    if not raw:
        raise CVError("Empty image data.")
    if len(raw) > max_bytes:
        raise CVError(f"Image payload is {len(raw)} bytes; maximum is {max_bytes} bytes.")
    if detect_image_mime(raw) is None:
        raise CVError("Unsupported image bytes (expected PNG, JPEG, or WebP).")

    try:
        with Image.open(io.BytesIO(raw)) as opened:
            if opened.format not in ALLOWED_INPUT_FORMATS:
                raise CVError(f"Unsupported image format: {opened.format}")
            opened.load()
            image = exif_transpose(opened)
    except CVError:
        raise
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise CVError(f"Could not decode image: {exc}") from exc

    return _check_decoded_size(image.convert("RGBA"))


def encode_png_b64(
    image: Image.Image,
    *,
    max_bytes: int = MAX_IMAGE_BYTES,
    expected_size: tuple[int, int] | None = None,
) -> str:
    """Encode a Pillow image as a validated base64 PNG string."""
    b64, mime = encode_image_b64(image, mime="image/png", max_bytes=max_bytes, expected_size=expected_size)
    if mime != "image/png":  # pragma: no cover - defensive
        raise CVError("Unexpected encoded MIME type.")
    return b64


def encode_image_b64(
    image: Image.Image,
    *,
    mime: str = "image/png",
    max_bytes: int = MAX_IMAGE_BYTES,
    expected_size: tuple[int, int] | None = None,
) -> tuple[str, str]:
    """Encode a Pillow image as ``(base64_string, mime)`` after validating the bytes."""
    _check_decoded_size(image)
    if mime == "image/png":
        pil_format = "PNG"
        out = image.convert("RGBA") if image.mode in ("CMYK", "YCbCr", "P", "LA", "PA") else image
    elif mime == "image/jpeg":
        pil_format = "JPEG"
        out = image.convert("RGB")
    elif mime == "image/webp":
        pil_format = "WEBP"
        out = image.convert("RGBA") if "A" in image.getbands() else image.convert("RGB")
    else:
        raise CVError(f"Unsupported output MIME type: {mime}")

    buf = io.BytesIO()
    try:
        out.save(buf, format=pil_format)
    except (OSError, ValueError) as exc:
        raise CVError(f"Could not encode {pil_format} image: {exc}") from exc
    raw = buf.getvalue()
    validate_output_image(raw, max_bytes=max_bytes, expected_size=expected_size)
    return base64.b64encode(raw).decode("ascii"), mime


def normalize_mask(
    mask: Image.Image | str | bytes | bytearray,
    *,
    size: tuple[int, int] | None = None,
    invert: bool = False,
) -> Image.Image:
    """Normalise a mask to single-channel ``L`` where 255 marks the edit region.

    Rules:
      * RGBA/LA images with a mostly transparent canvas treat alpha as the edit
        strength: opaque strokes become 255 and semi-transparent ("transparent")
        strokes become proportional grey values instead of being discarded.
      * Mostly opaque RGBA canvases with small transparent holes (the OpenAI
        image-edit mask convention) invert alpha so the transparent holes are the
        edit region.
      * Fully opaque masks (or masks whose alpha was stripped to 0) use luminance,
        so white marks the edit region and black marks the preserved region.
      * ``invert=True`` flips the resulting grey mask.
      * ``size`` resizes the mask with bilinear interpolation.
    """
    if isinstance(mask, (str, bytes, bytearray)):
        image = decode_b64_image(mask)
    elif isinstance(mask, Image.Image):
        image = exif_transpose(mask).convert("RGBA")
    else:
        raise CVError(f"Unsupported mask type: {type(mask).__name__}")

    r, _g, _b, a = image.split()
    a_min, a_max = a.getextrema()
    if a_min < 255 and a_max > 0:
        arr = np.asarray(a, dtype=np.uint8)
        total = arr.size
        opaque_fraction = int(np.count_nonzero(arr == 255)) / total
        transparent_fraction = int(np.count_nonzero(arr == 0)) / total
        if opaque_fraction >= 0.8 and transparent_fraction < 0.2:
            # Mostly opaque canvas with small transparent hole(s): hole = edit region.
            gray = ImageOps.invert(a)
        else:
            # Strokes painted over a transparent canvas: stroke = edit region.
            gray = a
    else:
        gray = ImageOps.grayscale(Image.merge("RGB", (r, r, r)))

    if invert:
        gray = ImageOps.invert(gray)

    if size is not None:
        w, h = _validate_size(size)
        if gray.size != (w, h):
            gray = gray.resize((w, h), Image.Resampling.BILINEAR)
    return gray


def fit_to_size(
    image: Image.Image,
    size: tuple[int, int],
    *,
    mode: str = "cover",
    resample: Image.Resampling = Image.Resampling.LANCZOS,
    fill: tuple[int, ...] = (0, 0, 0, 0),
) -> Image.Image:
    """Safely resize an image to ``size`` using cover, contain, or exact fit.

    ``cover`` centre-crops after scaling (no distortion), ``contain`` pads with
    ``fill`` (transparent by default), and ``exact`` stretches to the target.
    """
    w, h = _validate_size(size)
    src = exif_transpose(image)
    if src.mode in ("P", "LA", "PA") and ("transparency" in src.info or "A" in src.getbands()):
        src = src.convert("RGBA")

    if src.size == (w, h):
        return src.copy()

    if mode == "cover":
        return ImageOps.fit(src, (w, h), method=resample)
    if mode == "exact":
        return src.resize((w, h), resample)
    if mode == "contain":
        contained = ImageOps.contain(src, (w, h), method=resample)
        canvas_mode = "RGBA" if len(fill) == 4 else "RGB"
        canvas = Image.new(canvas_mode, (w, h), fill)
        offset = ((w - contained.width) // 2, (h - contained.height) // 2)
        canvas.paste(contained.convert(canvas_mode), offset)
        return canvas
    raise CVError(f"Unknown resize mode: {mode!r} (expected cover, contain, or exact).")


def composite_foreground(
    foreground: Image.Image,
    background: Image.Image | tuple[int, ...] | None = None,
    *,
    size: tuple[int, int] | None = None,
    offset: tuple[int, int] = (0, 0),
    matte: Image.Image | None = None,
) -> Image.Image:
    """Alpha-composite a foreground (with alpha matte) onto a replacement background.

    ``background`` may be a Pillow image, an RGB/RGBA colour tuple, or ``None``
    (transparent canvas).  If ``matte`` is supplied it replaces/multiplies the
    foreground's alpha channel.  Returns an RGBA image.
    """
    fg = exif_transpose(foreground).convert("RGBA")

    if matte is not None:
        m = normalize_mask(matte, size=fg.size)
        alpha = np.asarray(fg.getchannel("A"), dtype=np.float32)
        alpha = np.rint(alpha * (np.asarray(m, dtype=np.float32) / 255.0)).astype(np.uint8)
        fg.putalpha(Image.fromarray(alpha, mode="L"))

    if size is not None:
        canvas_size = _validate_size(size)
    elif isinstance(background, Image.Image):
        canvas_size = _validate_size(background.size)
    else:
        canvas_size = _validate_size(fg.size)

    if isinstance(background, Image.Image):
        bg = exif_transpose(background).convert("RGBA")
        canvas = bg if bg.size == canvas_size else fit_to_size(bg, canvas_size, mode="cover")
    elif isinstance(background, (tuple, list)) and len(background) in (3, 4):
        color = tuple(int(c) for c in background)
        if any(c < 0 or c > 255 for c in color):
            raise CVError("Background colour channels must be in 0..255.")
        canvas = Image.new("RGBA", canvas_size, color if len(color) == 4 else (*color, 255))
    elif background is None:
        canvas = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    else:
        raise CVError(f"Unsupported background type: {type(background).__name__}")

    try:
        ox, oy = int(offset[0]), int(offset[1])
    except (TypeError, ValueError, IndexError) as exc:
        raise CVError(f"Invalid composite offset: {offset!r}") from exc

    x0, y0 = max(0, ox), max(0, oy)
    x1, y1 = min(canvas.width, ox + fg.width), min(canvas.height, oy + fg.height)
    if x1 > x0 and y1 > y0:
        crop = fg.crop((x0 - ox, y0 - oy, x0 - ox + (x1 - x0), y0 - oy + (y1 - y0)))
        canvas.alpha_composite(crop, dest=(x0, y0))
    return canvas


def validate_output_image(
    data: bytes | bytearray | None,
    *,
    expected_size: tuple[int, int] | None = None,
    max_bytes: int = MAX_IMAGE_BYTES,
    min_bytes: int = MIN_OUTPUT_BYTES,
    allowed_mimes: tuple[str, ...] = ("image/png", "image/jpeg"),
) -> dict:
    """Validate encoded image bytes and return ``{mime, width, height, size_bytes}``.

    Checks that the bytes are non-empty, within byte/dimension/pixel limits, have
    a matching PNG/JPEG magic signature, and fully decode with Pillow.
    """
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise CVError("Output image is empty.")
    raw = bytes(data)
    if len(raw) < min_bytes:
        raise CVError(f"Output image is too small ({len(raw)} bytes).")
    if len(raw) > max_bytes:
        raise CVError(f"Output image is {len(raw)} bytes; maximum is {max_bytes} bytes.")

    mime = detect_image_mime(raw)
    if mime not in allowed_mimes:
        raise CVError(f"Output image is not a valid {', '.join(allowed_mimes)} file.")

    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw)) as img:
            img.load()
            width, height = _validate_size(img.size)
    except CVError:
        raise
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise CVError(f"Output image failed to decode: {exc}") from exc

    if expected_size is not None:
        expected = _validate_size(expected_size)
        if (width, height) != expected:
            raise CVError(f"Output image is {width}x{height}; expected {expected[0]}x{expected[1]}.")

    return {"mime": mime, "width": width, "height": height, "size_bytes": len(raw)}
