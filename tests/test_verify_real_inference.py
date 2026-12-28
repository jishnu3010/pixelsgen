"""Unittest coverage for the optional real-inference verification harness."""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "verify-real-inference.py"


class VerifyRealInferenceTests(unittest.TestCase):
    def run_script(self, env_overrides: dict[str, str]) -> subprocess.CompletedProcess[str]:
        env = os.environ.copy()
        for key in ("INFERENCE_URL", "CHECKPOINTS_DIR", "PIXELSGEN_REAL_CHECKPOINTS"):
            env.pop(key, None)
        env.update(env_overrides)
        return subprocess.run(
            [sys.executable, str(SCRIPT)],
            env=env,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )

    def test_skipped_without_inference_url(self) -> None:
        res = self.run_script({})
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertTrue(res.stdout.startswith("SKIPPED:"), res.stdout)
        self.assertIn("INFERENCE_URL", res.stdout)
        self.assertNotIn("PASS:", res.stdout)

    def test_skipped_without_real_checkpoints(self) -> None:
        with tempfile.TemporaryDirectory() as empty_dir:
            res = self.run_script({"INFERENCE_URL": "http://127.0.0.1:1", "CHECKPOINTS_DIR": empty_dir})
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertTrue(res.stdout.startswith("SKIPPED:"), res.stdout)
        self.assertIn("checkpoints", res.stdout.lower())
        self.assertNotIn("PASS:", res.stdout)

    def test_skipped_when_worker_unreachable(self) -> None:
        res = self.run_script({
            "INFERENCE_URL": "http://127.0.0.1:1",
            "PIXELSGEN_REAL_CHECKPOINTS": "1",
        })
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertTrue(res.stdout.startswith("SKIPPED:"), res.stdout)
        self.assertIn("not reachable", res.stdout)
        self.assertNotIn("PASS:", res.stdout)


if __name__ == "__main__":
    unittest.main()
