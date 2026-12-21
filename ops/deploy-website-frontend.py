#!/usr/bin/env python3
"""Build a CI artifact and apply UI-only releases to the active site's dist."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import urllib.request
import zipfile

SHA = re.compile(r"[0-9a-f]{40}\Z")
DIGEST = re.compile(r"[0-9a-f]{64}\Z")
ASSET = re.compile(r"assets/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\Z")
UI = re.compile(r"src/(?:components|pages|context)/.+\.(?:tsx|css)\Z")
MAX_BYTES = 2 * 1024**3
ROOT = Path("/opt/sanatpish")

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def sha_file(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def artifact_name(name):
    return name == "index.html" or (
        bool(ASSET.fullmatch(name)) and all(p not in (".", "..") for p in name.split("/"))
    )

def run(*args):
    return subprocess.check_output(args)

def git(*args):
    return run("git", "-C", str(ROOT), *args)

def compatible(paths):
    # The server may import shared src/utils, src/types, src/data etc. Never
    # infer compatibility for these or for public assets, dependencies or API code.
    allowed_metadata = ("crm/", "tests/", "docs/", ".github/workflows/")
    allowed_exact = {"ops/deploy-website-frontend.py", "ops/test_deploy_website_frontend.py", "scripts/tests/consumer-portal-responsive-smoke.cjs"}
    return [p for p in paths if not (
        UI.fullmatch(p) or p.startswith(allowed_metadata) or p in allowed_exact
    )]

def pack(dist, out, revision, public=None):
    require(SHA.fullmatch(revision), "INVALID_REVISION")
    require(not out.exists(), "OUTPUT_ALREADY_EXISTS")
    out.mkdir(parents=True)
    files = [dist / "index.html", *sorted((dist / "assets").rglob("*"))]
    manifest = {}
    for src in files:
        if src.is_dir():
            continue
        name = src.relative_to(dist).as_posix()
        require(src.is_file() and not src.is_symlink(), "UNSAFE_BUILD_FILE " + name)
        original = public / name if public and name.startswith("assets/") else None
        if original and original.is_file() and sha_file(original) == sha_file(src):
            continue
        require(artifact_name(name), "UNSAFE_BUILD_FILE " + name)
        dest = out / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
        manifest[name] = sha_file(dest)
    require("index.html" in manifest and any(k.endswith(".js") for k in manifest), "INCOMPLETE_BUILD")
    (out / "manifest.json").write_text(json.dumps({"format": 1, "revision": revision, "files": manifest}, sort_keys=True))

def extract(archive, dest, revision):
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        names = [i.filename for i in infos if not i.is_dir()]
        require(len(names) == len(set(names)), "DUPLICATE_ZIP_MEMBER")
        require(sum(i.file_size for i in infos) <= MAX_BYTES, "ZIP_TOO_LARGE")
        for i in infos:
            mode = (i.external_attr >> 16) & 0xFFFF
            require(not stat.S_ISLNK(mode), "SYMLINK_IN_ZIP")
            if i.is_dir():
                require(i.filename == "assets/" or artifact_name(i.filename.rstrip("/")), "UNSAFE_ZIP_DIRECTORY")
            else:
                require(i.filename == "manifest.json" or artifact_name(i.filename), "UNSAFE_ZIP_MEMBER")
        require("manifest.json" in names, "MISSING_MANIFEST")
        require(z.getinfo("manifest.json").file_size <= 4 * 1024**2, "MANIFEST_TOO_LARGE")
        m = json.loads(z.read("manifest.json"))
        require(m.get("format") == 1 and m.get("revision") == revision, "REVISION_MISMATCH")
        files = m.get("files")
        require(isinstance(files, dict) and set(files) == set(names) - {"manifest.json"}, "MANIFEST_FILE_MISMATCH")
        require("index.html" in files and any(n.endswith(".js") for n in files), "INCOMPLETE_BUNDLE")
        for name, digest in files.items():
            require(artifact_name(name) and isinstance(digest, str) and DIGEST.fullmatch(digest), "BAD_MANIFEST_ENTRY")
            path = dest / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with z.open(name) as src, path.open("xb") as target:
                shutil.copyfileobj(src, target)
            require(sha_file(path) == digest, "FILE_DIGEST_MISMATCH " + name)
        return files

def get(url):
    request = urllib.request.Request("http://127.0.0.1:3013" + url, headers={"Cache-Control": "no-cache", "Accept-Encoding": "identity"})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=15) as response:
        require(response.status == 200, "HTTP_CHECK_FAILED")
        return response.read()

def active_runtime():
    ids = run("docker", "ps", "-q").decode().split()
    require(ids, "NO_RUNNING_CONTAINERS")
    containers = json.loads(run("docker", "inspect", *ids))
    matches = [c for c in containers if any(
        p.get("HostIp") == "127.0.0.1" and p.get("HostPort") == "3013"
        for p in (c["NetworkSettings"]["Ports"].get("3000/tcp") or [])
    )]
    require(len(matches) == 1, "LIVE_CONTAINER_AMBIGUOUS")
    c = matches[0]
    mounts = c["Mounts"]
    app = [m for m in mounts if m["Destination"] == "/app"]
    require(len(app) == 1 and app[0]["Type"] == "bind" and app[0]["RW"], "UNSUPPORTED_APP_MOUNT")
    require(not any(m["Destination"] == "/app/dist" or m["Destination"].startswith("/app/dist/") for m in mounts), "DIST_MOUNT_OVERRIDE")
    path = Path(app[0]["Source"])
    require(path.is_absolute() and path.resolve() == path, "UNSAFE_APP_MOUNT")
    require(path.is_relative_to(ROOT / ".deploy/releases") or str(path).startswith("/opt/sanatpish-unified-stage-"), "UNRECOGNIZED_RELEASE_DIR")
    dist = path / "dist"
    require(dist.is_dir() and dist.resolve() == dist and (dist / "index.html").is_file(), "LIVE_DIST_MISSING")
    return c["Id"], dist

def safe_dest(dist, name):
    path = dist / name
    require(path.resolve() == path, "LIVE_ASSET_SYMLINK " + name)
    return path

def atomic_copy(src, target):
    fd, tempname = tempfile.mkstemp(prefix=".frontend-", dir=target.parent)
    try:
        with os.fdopen(fd, "wb") as stream, open(src, "rb") as source:
            shutil.copyfileobj(source, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(tempname, 0o644)
        os.replace(tempname, target)
    finally:
        if os.path.exists(tempname):
            os.unlink(tempname)

def apply(archive, expected_sha, revision):
    require(os.geteuid() == 0, "RUN_AS_ROOT")
    require(SHA.fullmatch(revision) and DIGEST.fullmatch(expected_sha), "INVALID_EXPECTED_DIGEST_OR_REVISION")
    require(sha_file(archive) == expected_sha, "ZIP_SHA256_MISMATCH")
    with open("/run/lock/sanatpish-main-release.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        remote = git("remote", "get-url", "origin").decode().strip()
        require(remote in ("git@github.com:javanwebi/script.git", "https://github.com/javanwebi/script.git"), "WRONG_REPOSITORY")
        git("fetch", "origin", "main")
        require(git("rev-parse", "FETCH_HEAD").decode().strip() == revision, "NOT_CURRENT_MAIN")
        health = json.loads(get("/api/health"))
        base = health.get("revision", "")
        require(health.get("database") == "ok" and SHA.fullmatch(base), "UNHEALTHY_OR_UNKNOWN_BACKEND")
        git("merge-base", "--is-ancestor", base, revision)
        paths = git("diff", "--no-renames", "--name-only", "-z", base, revision).decode().split("\0")
        blockers = compatible([p for p in paths if p])
        require(not blockers, "FULL_RELEASE_REQUIRED: " + ", ".join(blockers[:25]))
        cid, dist = active_runtime()
        with tempfile.TemporaryDirectory(prefix="site-frontend-") as tmp:
            stage = Path(tmp)
            files = extract(archive, stage, revision)
            # Never replace an existing asset with different content. Keeping old
            # hashes also keeps already-open customer tabs working.
            for name, digest in files.items():
                if name == "index.html":
                    continue
                target = safe_dest(dist, name)
                require(not target.exists() or (target.is_file() and sha_file(target) == digest), "ASSET_COLLISION " + name)
            for name, digest in files.items():
                if name == "index.html":
                    continue
                target = safe_dest(dist, name)
                if not target.exists():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    atomic_copy(stage / name, target)
                require(sha_file(target) == digest, "ASSET_VERIFY_FAILED " + name)
            index = safe_dest(dist, "index.html")
            require(hashlib.sha256(get("/?frontend-preflight=" + revision)).hexdigest() == sha_file(index), "LIVE_INDEX_NOT_SERVED_FROM_EXPECTED_MOUNT")
            require(active_runtime()[0] == cid, "LIVE_CONTAINER_CHANGED")
            backup_dir = dist.parent / ".frontend-rollbacks"
            require(backup_dir.resolve() == backup_dir, "UNSAFE_BACKUP_DIR")
            backup_dir.mkdir(mode=0o700, exist_ok=True)
            backup = backup_dir / (revision + "-" + sha_file(index) + ".html")
            if not backup.exists():
                shutil.copy2(index, backup)
            atomic_copy(stage / "index.html", index)
            try:
                require(hashlib.sha256(get("/?frontend-check=" + revision)).hexdigest() == files["index.html"], "NEW_INDEX_NOT_SERVED")
                js = next(n for n in files if n.endswith(".js"))
                require(hashlib.sha256(get("/" + js)).hexdigest() == files[js], "NEW_ASSET_NOT_SERVED")
                after = json.loads(get("/api/health"))
                require(after.get("database") == "ok" and after.get("revision") == base, "BACKEND_CHANGED_OR_UNHEALTHY")
                marker = stage / "frontend-revision.json"
                marker.write_text(json.dumps({"frontend_revision": revision, "backend_revision": base, "backup": str(backup)}))
                atomic_copy(marker, dist.parent / ".frontend-revision.json")
            except BaseException:
                atomic_copy(backup, index)
                print("PREVIOUS_FRONTEND_RESTORED", flush=True)
                raise
            print("WEBSITE_FRONTEND_DEPLOYED", revision, "BACKEND_UNCHANGED", base, "ROLLBACK_INDEX", backup, flush=True)

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="action", required=True)
    b = sub.add_parser("pack")
    b.add_argument("--dist", type=Path, required=True)
    b.add_argument("--output", type=Path, required=True)
    b.add_argument("--revision", required=True)
    b.add_argument("--public", type=Path, default=Path("public"))
    a = sub.add_parser("apply")
    a.add_argument("--artifact", type=Path, required=True)
    a.add_argument("--sha256", required=True)
    a.add_argument("--revision", required=True)
    args = p.parse_args()
    if args.action == "pack":
        pack(args.dist, args.output, args.revision, args.public)
    else:
        apply(args.artifact, args.sha256, args.revision)
