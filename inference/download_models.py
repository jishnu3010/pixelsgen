"""Download pinned open-weight checkpoints listed in inference/model_manifest.json.

Usage (on your own GPU host or Hugging Face Space — NOT inside Vercel serverless)::

    python -m inference.download_models              # all models
    python -m inference.download_models --only realesrgan-x4plus
    python -m inference.download_models --dry-run     # show URLs/sizes only

Weights are written to ``inference/checkpoints/`` (gitignored) and verified
against SHA-256 where the manifest provides one. No paid API keys are used;
every default model is public and ungated. Review third-party custom code
(BiRefNet auto_map) before enabling it in production.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any
from urllib.request import Request, urlopen

try:
    from . import contract
except ImportError:  # standalone script in a Hugging Face Space root
    import contract  # type: ignore[no-redef]

ROOT = Path(__file__).resolve().parent
CHECKPOINTS = ROOT / "checkpoints"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def download(url: str, dest: Path, expected_sha256: str | None = None) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        if expected_sha256 and sha256_file(dest) != expected_sha256:
            raise RuntimeError(f"Checksum mismatch for existing {dest.name}; delete or re-download it.")
        print(f"[skip] {dest.relative_to(ROOT)} already present")
        return
    print(f"[get ] {url} -> {dest.relative_to(ROOT)}")
    req = Request(url, headers={"User-Agent": "PIXELSGEN/1.0 (open-weight checkpoint downloader)"})
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urlopen(req, timeout=120) as res, tmp.open("wb") as out:
        while True:
            chunk = res.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
    if expected_sha256:
        actual = sha256_file(tmp)
        if actual != expected_sha256:
            tmp.unlink(missing_ok=True)
            raise RuntimeError(f"SHA-256 mismatch for {url}: got {actual}, expected {expected_sha256}")
    tmp.replace(dest)
    print(f"[ok  ] {dest.relative_to(ROOT)} ({dest.stat().st_size:,} bytes)")


def hf_resolve(repo: str, revision: str, filename: str) -> str:
    return f"https://huggingface.co/{repo}/resolve/{revision}/{filename}"


def model_files(spec: dict[str, Any]) -> list[tuple[str, str]]:
    """Returns (url, relative destination path) pairs for a manifest entry."""
    if "download_url" in spec:
        return [(spec["download_url"], Path(spec["checkpoint_path"]).name)]
    repo, rev = spec["repo"], spec["revision"]
    out: list[tuple[str, str]] = []
    for entry in spec.get("files", []):
        if entry.endswith("/"):
            continue  # directory handled via huggingface_hub snapshot_download below
        out.append((hf_resolve(repo, rev, entry), str(Path(spec["checkpoint_path"]) / entry)))
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only", action="append", choices=[m["id"] for m in contract.load_manifest()["models"]])
    parser.add_argument("--dry-run", action="store_true", help="print download plan without fetching")
    args = parser.parse_args(argv)
    specs = [m for m in contract.load_manifest()["models"] if not args.only or m["id"] in args.only]

    for spec in specs:
        print(f"\n=== {spec['id']} ({spec['license']}, {spec['size_bytes']:,} bytes) ===")
        if any(f.endswith("/") for f in spec.get("files", [])):
            try:
                from huggingface_hub import snapshot_download  # type: ignore[import-not-found]
            except ImportError:
                print("  [info] Full Diffusers/Transformers directories require `pip install huggingface_hub`.")
                print(f"  [info] Recommended: snapshot_download('{spec['repo']}', revision='{spec['revision']}', local_dir='{ROOT / spec['checkpoint_path']}')")
                continue
            if args.dry_run:
                print(f"  [plan] snapshot_download('{spec['repo']}', revision='{spec['revision']}') -> {spec['checkpoint_path']}")
            else:
                target = snapshot_download(spec["repo"], revision=spec["revision"], local_dir=str(ROOT / spec["checkpoint_path"]))
                print(f"  [ok  ] {target}")
            continue
        for url, rel in model_files(spec):
            dest = ROOT / rel
            if args.dry_run:
                print(f"  [plan] {url} -> {rel}")
            else:
                download(url, dest, spec.get("sha256") if spec.get("sha256") and "download_url" in spec else None)
    return 0


if __name__ == "__main__":
    sys.exit(main())
