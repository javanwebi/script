#!/usr/bin/env python3
"""Validate a CI-built website ZIP and unpack it into a disposable release stage."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import tarfile
import tempfile
import zipfile

ROOTS = ("dist", "node_modules", "public", "src/assets/catalog/belts", "src/assets/images/mobile", "src/assets/IMAGESITE/mobile")
MAX_UNPACKED = 12 * 1024**3

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def digest(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def mobile_manifest(root):
    folder = root / "src/assets/IMAGESITE/mobile"
    return {p.relative_to(folder).as_posix(): digest(p) for p in sorted(folder.rglob("*")) if p.is_file()} if folder.is_dir() else {}

def make_manifest(root, payload, revision, output):
    require(re.fullmatch(r"[0-9a-f]{40}", revision), "INVALID_REVISION")
    output.write_text(json.dumps({"format": 1, "revision": revision, "platform": "linux-x64-node22-bookworm", "payload_sha256": digest(payload), "mobile": mobile_manifest(root)}, sort_keys=True))

def allowed(name):
    return name and not name.startswith("/") and not any(p in ("", ".", "..") for p in name.split("/")) and any(name == r or name.startswith(r + "/") for r in ROOTS)

def unpack(archive, expected, revision, stage):
    require(re.fullmatch(r"[0-9a-f]{64}", expected) and re.fullmatch(r"[0-9a-f]{40}", revision), "INVALID_BUILD_IDENTITY")
    require(digest(archive) == expected, "BUILD_ZIP_SHA256_MISMATCH")
    require(stage.is_dir() and not (stage / "dist").exists() and not (stage / "node_modules").exists(), "STAGE_NOT_FRESH")
    with tempfile.TemporaryDirectory(prefix="website-build-", dir=stage.parent) as tmp:
        payload = Path(tmp) / "build.tar.gz"
        with zipfile.ZipFile(archive) as z:
            require(sorted(z.namelist()) == ["build.tar.gz", "manifest.json"], "UNEXPECTED_ZIP_LAYOUT")
            require(z.getinfo("manifest.json").file_size <= 2*1024**2, "MANIFEST_TOO_LARGE")
            require(z.getinfo("build.tar.gz").file_size <= MAX_UNPACKED, "PAYLOAD_TOO_LARGE")
            m = json.loads(z.read("manifest.json"))
            require(m.get("format") == 1 and m.get("revision") == revision and m.get("platform") == "linux-x64-node22-bookworm", "BUILD_REVISION_OR_PLATFORM_MISMATCH")
            # Local owner-managed assets must not silently disappear or differ.
            local = mobile_manifest(stage)
            require(all(m.get("mobile", {}).get(name) == value for name, value in local.items()), "OWNER_MOBILE_ASSETS_DIFFER_FROM_CI_BUILD")
            with z.open("build.tar.gz") as src, payload.open("xb") as dst:
                shutil.copyfileobj(src, dst)
        require(digest(payload) == m.get("payload_sha256"), "BUILD_PAYLOAD_SHA256_MISMATCH")
        with tarfile.open(payload, "r:gz") as t:
            entries = t.getmembers()
            require(sum(i.size for i in entries) <= MAX_UNPACKED, "BUILD_UNPACKED_TOO_LARGE")
            seen = set()
            for i in entries:
                name = i.name.rstrip("/")
                require(allowed(name) and name not in seen, "UNSAFE_OR_DUPLICATE_TAR_PATH " + name)
                seen.add(name)
                require(i.isfile() or i.isdir() or i.issym(), "UNSAFE_TAR_TYPE " + name)
                if i.issym():
                    require(name.startswith("node_modules/") and not i.linkname.startswith("/"), "UNSAFE_SYMLINK")
                    target = os.path.normpath(os.path.join(os.path.dirname(name), i.linkname))
                    require(target.startswith("node_modules/"), "SYMLINK_ESCAPES_DEPENDENCIES")
            # Python 3.12 data filter rejects traversal and masks unsafe permissions.
            t.extractall(stage, filter="data")
    for name in ("dist/index.html", "dist/forza-runtime/stt/vosk.js", "dist/models/u2netp.onnx", "dist/forza-runtime/ort/ort-wasm-simd.wasm", "node_modules/tsx/package.json"):
        require((stage / name).is_file() and (stage / name).stat().st_size > 0, "INCOMPLETE_BUILD " + name)
    require(mobile_manifest(stage) == m.get("mobile"), "MOBILE_MANIFEST_MISMATCH")
    print("VERIFIED_PREBUILT_WEBSITE_READY", revision, flush=True)

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="action", required=True)
    m = sub.add_parser("manifest")
    m.add_argument("--root", type=Path, required=True)
    m.add_argument("--payload", type=Path, required=True)
    m.add_argument("--revision", required=True)
    m.add_argument("--output", type=Path, required=True)
    a = sub.add_parser("unpack")
    a.add_argument("--artifact", type=Path, required=True)
    a.add_argument("--sha256", required=True)
    a.add_argument("--revision", required=True)
    a.add_argument("--stage", type=Path, required=True)
    args = p.parse_args()
    if args.action == "manifest":
        make_manifest(args.root, args.payload, args.revision, args.output)
    else:
        unpack(args.artifact, args.sha256, args.revision, args.stage)
