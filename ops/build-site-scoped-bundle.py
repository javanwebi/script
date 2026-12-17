#!/usr/bin/env python3
"""Rehearse narrowly scoped website code archives, without deploying anything."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

RUNTIME = {"api/portal.ts", "server/db/repository.ts"}
NON_RUNTIME = {
    "ops/build-site-scoped-bundle.py",
    "ops/test_build_site_scoped_bundle.py",
    ".github/workflows/site-scoped-bundle.yml",
}

def git(*args):
    return subprocess.check_output(["git", *args])

def classify(changes):
    selected = []
    for status, path in changes:
        if path in NON_RUNTIME or path.startswith(("tests/", "docs/")):
            continue
        if status != "M" or path not in RUNTIME:
            raise ValueError(f"FULL_OR_SPECIAL_RELEASE_REQUIRED: {status} {path}")
        selected.append(path)
    if not selected:
        raise ValueError("NO_SCOPED_RUNTIME_CHANGES")
    return sorted(set(selected))

def build(base, target, output):
    if base == target or any(not re.fullmatch(r"[a-f0-9]{40}", x) for x in (base, target)):
        raise ValueError("EXACT_DISTINCT_COMMIT_SHAS_REQUIRED")
    for revision in (base, target):
        if git("cat-file", "-t", revision).strip() != b"commit":
            raise ValueError("NOT_A_COMMIT")
    subprocess.run(["git", "merge-base", "--is-ancestor", base, target], check=True)
    raw = git("diff", "--name-status", "-z", "--no-renames", base, target)
    fields = raw.decode("utf-8").split("\0")
    if fields.pop() != "" or len(fields) % 2:
        raise ValueError("INVALID_DIFF")
    payloads, files = {}, []
    for path in classify(zip(fields[::2], fields[1::2])):
        for revision in (base, target):
            if not git("ls-tree", revision, "--", path).startswith(b"100644 blob "):
                raise ValueError(f"REGULAR_FILE_REQUIRED: {path}")
        previous = git("show", f"{base}:{path}")
        data = git("show", f"{target}:{path}")
        if max(len(previous), len(data)) > 8 * 1024 * 1024:
            raise ValueError("FILE_TOO_LARGE")
        files.append({"path": path, "base_sha256": hashlib.sha256(previous).hexdigest(),
                      "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)})
        payloads[path] = data
    manifest = {"schema": 1, "scope": "website-quote-code-only", "base": base,
                "target": target, "files": files, "deployable": False}
    with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, sort_keys=True, indent=2))
        for path, data in payloads.items():
            archive.writestr("payload/" + path, data)
    return manifest

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--target", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(build(args.base, args.target, args.output), indent=2))
