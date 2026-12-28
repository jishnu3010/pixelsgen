"""Offline unit tests for PIXELSGEN CV helpers and the FastAPI worker contract.

Uses only synthetic Pillow images and stub engines: no model downloads, no
network calls, no claim that model weights were executed.
"""

from __future__ import annotations

import base64
import io
import os
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw

from inference import api_app, cv_engine


def _solid_png(size: tuple[int, int] = (16, 16), color: tuple[int, ...] = (10, 20, 30, 255)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _png_b64(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


class CVEngineTests(unittest.TestCase):
    def test_decode_encode_roundtrip_and_data_uri(self) -> None:
        src = Image.new("RGBA", (12, 9), (0, 0, 0, 0))
        for x in range(12):
            for y in range(9):
                src.putpixel((x, y), (x * 20, y * 25, 100, x * 20))
        b64 = cv_engine.encode_png_b64(src)
        self.assertIsInstance(b64, str)

        decoded = cv_engine.decode_b64_image(b64)
        self.assertEqual(decoded.mode, "RGBA")
        self.assertEqual(decoded.size, (12, 9))
        self.assertEqual(decoded.getpixel((5, 4)), src.getpixel((5, 4)))

        data_uri = "data:image/png;base64," + b64
        self.assertEqual(cv_engine.decode_b64_image(data_uri).tobytes(), decoded.tobytes())

        wrapped = "\n".join(b64[i : i + 40] for i in range(0, len(b64), 40))
        self.assertEqual(cv_engine.decode_b64_image(wrapped).size, (12, 9))
        self.assertEqual(cv_engine.decode_b64_image(_solid_png()).size, (16, 16))

    def test_decode_rejects_bad_inputs(self) -> None:
        for bad in (None, "", "not base64!!!", base64.b64encode(b"hello world").decode("ascii")):
            with self.subTest(bad=repr(bad)), self.assertRaises(cv_engine.CVError):
                cv_engine.decode_b64_image(bad)
        with self.assertRaises(cv_engine.CVError):
            cv_engine.decode_b64_image(_png_b64(Image.new("RGBA", (8, 8))), max_bytes=16)
        with self.assertRaises(cv_engine.CVError):
            cv_engine.decode_b64_image(cv_engine.MAGIC_PNG + b"corrupt" * 10)

    def test_exif_transpose(self) -> None:
        src = Image.new("RGB", (20, 10), (200, 30, 40))
        exif = src.getexif()
        exif[274] = 6  # Rotate 90 CW -> 10x20
        buf = io.BytesIO()
        src.save(buf, format="JPEG", exif=exif.tobytes())

        with Image.open(io.BytesIO(buf.getvalue())) as raw:
            self.assertEqual(raw.size, (20, 10))
            fixed = cv_engine.exif_transpose(raw)
        self.assertEqual(fixed.size, (10, 20))
        self.assertNotIn(274, fixed.getexif())

    def test_normalize_mask_transparent_and_semi_transparent_strokes(self) -> None:
        mask = Image.new("RGBA", (20, 20), (0, 0, 0, 0))
        draw = ImageDraw.Draw(mask)
        draw.rectangle((2, 2, 8, 8), fill=(255, 255, 255, 128))
        draw.rectangle((12, 12, 18, 18), fill=(255, 0, 0, 255))
        norm = cv_engine.normalize_mask(mask)
        self.assertEqual(norm.mode, "L")
        self.assertEqual(norm.size, (20, 20))
        self.assertEqual(norm.getpixel((0, 0)), 0)
        self.assertAlmostEqual(norm.getpixel((5, 5)), 128, delta=1)
        self.assertEqual(norm.getpixel((15, 15)), 255)

        resized = cv_engine.normalize_mask(mask, size=(10, 10))
        self.assertEqual(resized.size, (10, 10))
        self.assertEqual(cv_engine.normalize_mask(_png_b64(mask)).mode, "L")

        # Mostly opaque canvas with a small transparent hole (OpenAI edit mask style).
        holed = Image.new("RGBA", (20, 20), (255, 255, 255, 255))
        ImageDraw.Draw(holed).rectangle((8, 8, 11, 11), fill=(0, 0, 0, 0))
        hole_norm = cv_engine.normalize_mask(holed)
        self.assertEqual(hole_norm.getpixel((0, 0)), 0)
        self.assertEqual(hole_norm.getpixel((10, 10)), 255)

    def test_normalize_mask_black_white_invert_and_zero_alpha_fallback(self) -> None:
        bw = Image.new("RGB", (10, 10), (0, 0, 0))
        ImageDraw.Draw(bw).rectangle((3, 3, 7, 7), fill=(255, 255, 255))
        norm = cv_engine.normalize_mask(bw)
        self.assertEqual(norm.mode, "L")
        self.assertEqual(norm.getpixel((0, 0)), 0)
        self.assertEqual(norm.getpixel((5, 5)), 255)
        inv = cv_engine.normalize_mask(bw, invert=True)
        self.assertEqual(inv.getpixel((0, 0)), 255)
        self.assertEqual(inv.getpixel((5, 5)), 0)

        # Some encoders drop alpha while keeping white strokes in RGB.
        stripped = Image.new("RGBA", (10, 10), (0, 0, 0, 0))
        ImageDraw.Draw(stripped).rectangle((3, 3, 7, 7), fill=(255, 255, 255, 0))
        self.assertEqual(cv_engine.normalize_mask(stripped).getpixel((5, 5)), 255)

    def test_composite_foreground_alpha_and_backgrounds(self) -> None:
        fg = Image.new("RGBA", (8, 8), (255, 0, 0, 128))
        bg = Image.new("RGBA", (8, 8), (0, 0, 255, 255))
        out = cv_engine.composite_foreground(fg, bg)
        self.assertEqual(out.mode, "RGBA")
        self.assertEqual(out.size, (8, 8))
        r, g, b, a = out.getpixel((4, 4))
        self.assertAlmostEqual(r, 127, delta=2)
        self.assertEqual(g, 0)
        self.assertAlmostEqual(b, 128, delta=2)
        self.assertEqual(a, 255)

        transparent = cv_engine.composite_foreground(fg, None)
        self.assertEqual(transparent.getpixel((4, 4))[3], 128)

        solid = cv_engine.composite_foreground(fg, (0, 0, 255))
        self.assertEqual(solid.size, (8, 8))
        self.assertEqual(solid.getpixel((0, 0))[3], 255)

        matte = Image.new("L", (8, 8), 0)
        ImageDraw.Draw(matte).rectangle((2, 2, 5, 5), fill=255)
        masked = cv_engine.composite_foreground(fg, bg, matte=matte)
        self.assertEqual(masked.getpixel((0, 0)), (0, 0, 255, 255))
        self.assertAlmostEqual(masked.getpixel((4, 4))[0], 127, delta=2)

        shifted = cv_engine.composite_foreground(fg, bg, offset=(6, 6))
        self.assertEqual(shifted.getpixel((0, 0)), (0, 0, 255, 255))
        self.assertAlmostEqual(shifted.getpixel((7, 7))[0], 127, delta=2)

        larger = cv_engine.composite_foreground(fg, bg, size=(16, 16))
        self.assertEqual(larger.size, (16, 16))

    def test_fit_to_size_modes(self) -> None:
        src = Image.new("RGBA", (20, 10), (10, 20, 30, 255))
        cover = cv_engine.fit_to_size(src, (10, 10), mode="cover")
        self.assertEqual(cover.size, (10, 10))
        self.assertEqual(cover.getpixel((5, 5)), (10, 20, 30, 255))

        contain = cv_engine.fit_to_size(src, (20, 20), mode="contain")
        self.assertEqual(contain.size, (20, 20))
        self.assertEqual(contain.getpixel((0, 0)), (0, 0, 0, 0))
        self.assertEqual(contain.getpixel((10, 10)), (10, 20, 30, 255))

        exact = cv_engine.fit_to_size(src, (5, 3), mode="exact")
        self.assertEqual(exact.size, (5, 3))
        with self.assertRaises(cv_engine.CVError):
            cv_engine.fit_to_size(src, (5, 5), mode="unknown")
        with self.assertRaises(cv_engine.CVError):
            cv_engine.fit_to_size(src, (0, 5))

    def test_validate_output_image(self) -> None:
        png = _solid_png((12, 8))
        info = cv_engine.validate_output_image(png, expected_size=(12, 8))
        self.assertEqual(info["mime"], "image/png")
        self.assertEqual((info["width"], info["height"]), (12, 8))
        self.assertEqual(info["size_bytes"], len(png))

        jpg_buf = io.BytesIO()
        Image.new("RGB", (12, 8), (255, 0, 0)).save(jpg_buf, format="JPEG")
        jpeg = jpg_buf.getvalue()
        self.assertEqual(cv_engine.validate_output_image(jpeg)["mime"], "image/jpeg")

        jpeg_b64, mime = cv_engine.encode_image_b64(Image.new("RGB", (8, 8), (5, 6, 7)), mime="image/jpeg")
        self.assertEqual(mime, "image/jpeg")
        self.assertEqual(cv_engine.validate_output_image(base64.b64decode(jpeg_b64))["width"], 8)

        for bad, kwargs in (
            (b"", {}),
            (b"not an image at all", {}),
            (png, {"expected_size": (99, 99)}),
            (png[:-10], {}),
            (png, {"max_bytes": 10}),
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(cv_engine.CVError):
                cv_engine.validate_output_image(bad, **kwargs)


class ApiAppContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        from fastapi.testclient import TestClient

        cls.client = TestClient(api_app.app)

    def setUp(self) -> None:
        api_app._MANIFEST_CACHE = {}
        api_app._DEPS_CACHE = {}

    def test_health_reports_manifest_and_dependencies(self) -> None:
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertIsInstance(body["models"], list)
        self.assertIn("text-to-image", body["operations"])
        self.assertTrue(body["dependencies"]["pillow"]["available"])
        self.assertTrue(body["dependencies"]["numpy"]["available"])
        self.assertTrue(body["dependencies"]["fastapi"]["available"])
        self.assertEqual(body["limits"]["max_image_bytes"], 10 * 1024 * 1024)

    def test_infer_validation_errors(self) -> None:
        base = {"operation": "text-to-image", "width": 64, "height": 64}
        for extra in (
            {"operation": "unknown-operation"},
            {"image": "%%%not-base64%%%"},
            {"width": 9000},
            {"steps": 0},
            {"image": base64.b64encode(b"not really a png").decode("ascii")},
        ):
            payload = {**base, **extra}
            with self.subTest(payload=payload):
                res = self.client.post("/infer", json=payload)
                self.assertEqual(res.status_code, 400)
                self.assertIn("detail", res.json())
        res = self.client.post("/infer", content=b"{invalid json", headers={"Content-Type": "application/json"})
        self.assertEqual(res.status_code, 400)

    def test_infer_returns_503_when_engine_unavailable(self) -> None:
        with patch.object(api_app, "_load_engine", side_effect=RuntimeError("Inference engine unavailable: no weights")):
            res = self.client.post("/infer", json={"operation": "text-to-image", "prompt": "a cat", "width": 64, "height": 64})
        self.assertEqual(res.status_code, 503)
        body = res.json()
        self.assertNotIn("images", body)
        self.assertIn("detail", body)
        self.assertNotIn("C:\\", body["detail"])

    def test_infer_contract_mapping_and_response_shape(self) -> None:
        calls: list[dict] = []

        class StubEngine:
            @staticmethod
            def infer(**kwargs):
                calls.append(kwargs)
                buf = io.BytesIO()
                Image.new("RGBA", (kwargs["width"], kwargs["height"]), (12, 34, 56, 255)).save(buf, format="PNG")
                return [(buf.getvalue(), "image/png")]

        payload = {
            "operation": "inpainting",
            "prompt": "fill with sky",
            "negativePrompt": "blur",
            "image": _png_b64(Image.new("RGBA", (64, 64), (0, 0, 0, 255))),
            "mask": _png_b64(Image.new("RGBA", (64, 64), (255, 255, 255, 255))),
            "width": 64,
            "height": 64,
            "steps": 12,
            "seed": 7,
        }
        with patch.object(api_app, "_load_engine", return_value=StubEngine):
            res = self.client.post("/infer", json=payload)
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(len(body["images"]), 1)
        self.assertEqual(body["images"][0]["mime"], "image/png")
        out = cv_engine.validate_output_image(base64.b64decode(body["images"][0]["base64"]), expected_size=(64, 64))
        self.assertEqual(out["width"], 64)
        self.assertEqual(len(calls), 1)
        expected_keys = {
            "operation",
            "prompt",
            "negative_prompt",
            "image_b64",
            "mask_b64",
            "width",
            "height",
            "steps",
            "seed",
        }
        self.assertEqual(set(calls[0]), expected_keys)
        self.assertEqual(calls[0]["negative_prompt"], "blur")
        self.assertEqual(calls[0]["operation"], "inpaint")
        self.assertEqual(calls[0]["seed"], 7)

    def test_infer_snake_case_aliases_and_empty_engine_result(self) -> None:
        class EmptyEngine:
            @staticmethod
            def infer(**kwargs):
                return []

        with patch.object(api_app, "_load_engine", return_value=EmptyEngine):
            res = self.client.post(
                "/infer",
                json={
                    "operation": "background_removal",
                    "prompt": "",
                    "negative_prompt": None,
                    "image_b64": _png_b64(Image.new("RGBA", (8, 8), (1, 2, 3, 255))),
                    "size": "64x64",
                },
            )
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["code"], "empty_result")

    def test_api_key_auth_is_constant_time_and_optional(self) -> None:
        class StubEngine:
            @staticmethod
            def infer(**kwargs):
                buf = io.BytesIO()
                Image.new("RGBA", (kwargs["width"], kwargs["height"]), (1, 2, 3, 255)).save(buf, format="PNG")
                return [(buf.getvalue(), "image/png")]

        payload = {"operation": "text-to-image", "prompt": "test", "width": 64, "height": 64}
        with patch.dict(os.environ, {"INFERENCE_API_KEY": "s3cr3t-key"}):
            with patch.object(api_app, "_load_engine", return_value=StubEngine):
                self.assertEqual(self.client.post("/infer", json=payload).status_code, 401)
                self.assertEqual(
                    self.client.post("/infer", json=payload, headers={"X-API-Key": "wrong"}).status_code,
                    401,
                )
                for headers in (
                    {"X-API-Key": "s3cr3t-key"},
                    {"INFERENCE_API_KEY": "s3cr3t-key"},
                    {"Authorization": "Bearer s3cr3t-key"},
                ):
                    self.assertEqual(self.client.post("/infer", json=payload, headers=headers).status_code, 200)
            self.assertEqual(self.client.get("/health").status_code, 200)
            self.assertTrue(self.client.get("/health").json()["api_key_required"])

    def test_body_size_limit(self) -> None:
        big = b'{"operation":"text-to-image","prompt":"' + (b"x" * (api_app.MAX_BODY_BYTES + 1024)) + b'"}'
        res = self.client.post("/infer", content=big, headers={"Content-Type": "application/json"})
        self.assertEqual(res.status_code, 413)
        self.assertEqual(res.json()["code"], "payload_too_large")


if __name__ == "__main__":
    unittest.main()
