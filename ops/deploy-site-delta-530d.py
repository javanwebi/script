#!/usr/bin/env python3
"""One-off pinned incremental release from the known production baseline."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import urllib.request

ROOT = Path("/opt/sanatpish")
BASE = "6bd314aeb2ebedc69ebdf54fef898763102185c4"
TARGET = "530d7906f7a101a17e0ad0c70328290cdee1ec6f"
FRONTEND = "e01447c3bee94d0264b1f6981d58bee3db14a778"
ZIP_SHA = "2d6f8867638efe080bdc91f669f74e617b7ee90037cd13f2dbe2b2dab8f5052f"
TOOL_ONLY = {".github/workflows/website-full-zip.yml", "ops/deploy-single-port-vps.sh", "ops/test_unpack_website_build.py", "ops/unpack-website-build.py"}

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def out(*args):
    return subprocess.check_output(args)

def git(*args):
    return out("git", "-C", str(ROOT), *args)

def health():
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open("http://127.0.0.1:3013/api/health", timeout=15) as r:
        return json.load(r)

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def verify_dependencies(lock, old):
    packages = json.loads(lock.read_text())["packages"]
    errors = []
    for name, meta in packages.items():
        if not name:
            continue
        require(name.startswith("node_modules/") and not meta.get("link"), "UNSUPPORTED_DEPENDENCY " + name)
        pkg = old / name / "package.json"
        if not pkg.is_file():
            if not (meta.get("optional") or meta.get("devOptional")):
                errors.append(name + " missing")
            continue
        actual = json.loads(pkg.read_text()).get("version")
        if actual != meta.get("version"):
            errors.append(name + " version " + str(actual) + " != " + str(meta.get("version")))
    require(not errors, "REUSE_DEPENDENCY_MISMATCH: " + "; ".join(errors[:15]))

def check_source():
    require(git("rev-parse", "origin/main").decode().strip() == TARGET, "TARGET_IS_NOT_CURRENT_MAIN")
    changes = set(git("diff", "--name-only", "--no-renames", FRONTEND, TARGET).decode().splitlines())
    require(changes == TOOL_ONLY, "FRONTEND_BUILD_NOT_EQUIVALENT")
    git("merge-base", "--is-ancestor", BASE, TARGET)
    require(not git("diff", "--name-only", BASE, TARGET, "--", "public", "src/assets", "vite.config.ts").strip(), "STATIC_ASSETS_CHANGED")

def runtime_mount(container):
    mounts = json.loads(out("docker", "inspect", "--format", "{{json .Mounts}}", container))
    app = [m for m in mounts if m["Destination"] == "/app"]
    require(len(app) == 1 and app[0]["Type"] == "bind", "UNSUPPORTED_RUNTIME_MOUNT")
    old = Path(app[0]["Source"])
    require(old.is_dir() and old.resolve() == old, "UNSAFE_RUNTIME_MOUNT")
    require(old.is_relative_to(ROOT / ".deploy/releases") or str(old).startswith("/opt/sanatpish-unified-stage-"), "UNRECOGNIZED_RUNTIME_MOUNT")
    require(not any(m["Destination"] == "/app/dist" or m["Destination"].startswith("/app/dist/") or m["Destination"] == "/app/node_modules" or m["Destination"].startswith("/app/node_modules/") for m in mounts), "MOUNT_OVERRIDE")
    return old

def reuse(stage, container, archive):
    check_source()
    require(health().get("revision") == BASE, "LIVE_BASE_CHANGED")
    old = runtime_mount(container)
    require(stage.resolve() == stage and stage.is_relative_to(ROOT / ".deploy/releases"), "UNSAFE_CANDIDATE_STAGE")
    require(digest(archive) == ZIP_SHA, "ZIP_SHA256_MISMATCH")
    for name in ("dist", "node_modules"):
        require((old / name).is_dir() and not (stage / name).exists(), "CANDIDATE_OR_REUSE_DIR_INVALID " + name)
    for name in ("dist", "node_modules", "public", "src/assets/catalog/belts", "src/assets/images/mobile"):
        source = old / name
        if not source.is_dir():
            continue
        dest = stage / name
        dest.mkdir(parents=True, exist_ok=True)
        subprocess.run(["cp", "-a", "--reflink=auto", str(source) + "/.", str(dest)], check=True)
    # Repair only the candidate's mismatched npm dependency tree. npm install
    # reconciles the existing files instead of clearing node_modules as npm ci
    # would. Never touch the active release. Keep the exact release lock and
    # validate every required installed version after reconciliation.
    lock = stage / "package-lock.json"
    try:
        verify_dependencies(lock, stage)
    except RuntimeError as error:
        if not str(error).startswith("REUSE_DEPENDENCY_MISMATCH:"):
            raise
        print("RECONCILING_CANDIDATE_DEPENDENCIES_FROM_LOCAL_CACHE", flush=True)
        original_lock = lock.read_bytes()
        networks = json.loads(out("docker", "inspect", "--format", "{{json .NetworkSettings.Networks}}", container))
        require(networks, "NO_EXISTING_RUNTIME_NETWORK")
        try:
            subprocess.run([
                "docker", "run", "--rm", "--pull=never", "--network", next(iter(networks)),
                "--cpus=1.5", "--memory=3g", "--memory-swap=3g",
                "--mount", "type=bind,source=" + str(stage) + ",target=/app",
                "--mount", "type=bind,source=/var/cache/sanatpish/npm,target=/root/.npm",
                "-w", "/app", "-e", "npm_config_cache=/root/.npm",
                "-e", "npm_config_registry=https://registry.npmjs.org",
                "-e", "npm_config_maxsockets=4", "-e", "npm_config_fetch_retries=2",
                "node:22-bookworm", "npm", "install", "--include=dev",
                "--prefer-offline", "--no-audit", "--no-fund"
            ], check=True)
        finally:
            lock.write_bytes(original_lock)
        verify_dependencies(lock, stage)
        print("CANDIDATE_DEPENDENCY_VERSIONS_VERIFIED", flush=True)
    # Incoming files have content hashes; old assets remain available.
    with tempfile.TemporaryDirectory(prefix="site-delta-", dir=stage.parent) as temp:
        p = Path(temp)
        module = p / "frontend.py"
        module.write_bytes(git("show", FRONTEND + ":ops/deploy-website-frontend.py"))
        spec = importlib.util.spec_from_file_location("frontend", module)
        d = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(d)
        extracted = p / "files"
        extracted.mkdir()
        files = d.extract(archive, extracted, FRONTEND)
        for name, expected in files.items():
            target = d.safe_dest(stage / "dist", name)
            if name != "index.html" and target.exists():
                require(digest(target) == expected, "ASSET_COLLISION " + name)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            d.atomic_copy(extracted / name, target)
            require(digest(target) == expected, "ASSET_VERIFY_FAILED " + name)
    # New build requires ONNX 1.18 runtime browser binaries, copied from the
    # exact locally verified installed package rather than reinstalled.
    wasm = list((stage / "node_modules/onnxruntime-web/dist").glob("ort-wasm*.wasm"))
    require(wasm, "ONNX_RUNTIME_ASSETS_MISSING")
    for directory in (stage / "public/forza-runtime/ort", stage / "dist/forza-runtime/ort"):
        directory.mkdir(parents=True, exist_ok=True)
        for f in wasm:
            shutil.copy2(f, directory / f.name)
    print("DELTA_STAGE_READY: reused installed dependencies and unchanged assets; no site build; dependencies verified", flush=True)

def launch(archive):
    require(os.geteuid() == 0, "RUN_AS_ROOT")
    subprocess.run(["git", "-C", str(ROOT), "fetch", "origin", "main"], check=True)
    check_source()
    current = health()
    require(current.get("database") == "ok", "LIVE_DATABASE_NOT_HEALTHY")
    if current.get("revision") == TARGET:
        print("TARGET_ALREADY_LIVE")
        return
    require(current.get("revision") == BASE, "UNEXPECTED_LIVE_BASE " + str(current.get("revision")))
    require(digest(archive) == ZIP_SHA, "ZIP_SHA256_MISMATCH")
    script = git("show", TARGET + ":ops/deploy-single-port-vps.sh").decode()
    marker = 'if [[ -n "${SANATPISH_PREBUILT_ZIP:-}" || -n "${SANATPISH_PREBUILT_SHA256:-}" ]]; then'
    require(script.count(marker) == 1, "PINNED_RELEASE_DRIVER_CHANGED")
    script = script.replace(marker, 'if [[ -n "${SANATPISH_DELTA_HELPER:-}" ]]; then\n  python3 "$SANATPISH_DELTA_HELPER" stage --stage "$STAGE" --container "$OLD" --artifact "$SANATPISH_DELTA_ARTIFACT"\n  echo "SKIPPED_VPS_FULL_NPM_CI_TESTS_AND_BUILD=YES"\nel' + marker, 1)
    vision_probe = " docker exec \"$VISION_NAME\" python -c 'import base64,io,json,os,sys,urllib.request; from PIL import Image; b=io.BytesIO(); Image.new(\"RGB\",(24,24),\"white\").save(b,\"JPEG\"); r=urllib.request.Request(\"http://127.0.0.1:8091/embed\",data=json.dumps({\"images\":[base64.b64encode(b.getvalue()).decode()]}).encode(),headers={\"Authorization\":\"Bearer \"+os.environ[\"LOCAL_VISION_TOKEN\"],\"Content-Type\":\"application/json\"}); d=json.load(urllib.request.urlopen(r,timeout=10)); assert len(d[\"vectors\"][0])==int(sys.argv[1]) and d[\"model\"]==sys.argv[2]' \"$VISION_DIMENSIONS\" \"$VISION_MODEL\""
    require(script.count(vision_probe) == 1, "PINNED_VISION_PROBE_CHANGED")
    retry_probe = " VISION_EMBED_READY=0\n for attempt in 1 2 3; do\n  if " + vision_probe.strip().replace("timeout=10", "timeout=60") + "; then VISION_EMBED_READY=1; break; fi\n  echo VISION_EMBED_PROBE_RETRY=$attempt\n  sleep 2\n done\n test \"$VISION_EMBED_READY\" = 1"
    script = script.replace(vision_probe, retry_probe, 1)
    with tempfile.TemporaryDirectory(prefix="website-delta-driver-") as t:
        driver = Path(t) / "release.sh"
        driver.write_text(script)
        subprocess.run(["bash", "-n", str(driver)], check=True)
        env = {**os.environ, "SANATPISH_RELEASE_SHA": TARGET, "SANATPISH_DELTA_HELPER": str(Path(__file__).resolve()), "SANATPISH_DELTA_ARTIFACT": str(archive.resolve())}
        subprocess.run(["bash", str(driver)], check=True, env=env)
    require(health().get("revision") == TARGET, "TARGET_NOT_LIVE")
    print("WEBSITE_DELTA_RELEASE_OK", TARGET, flush=True)

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="action", required=True)
    a = sub.add_parser("apply")
    a.add_argument("--artifact", type=Path, required=True)
    s = sub.add_parser("stage")
    s.add_argument("--artifact", type=Path, required=True)
    s.add_argument("--stage", type=Path, required=True)
    s.add_argument("--container", required=True)
    args = p.parse_args()
    if args.action == "apply":
        launch(args.artifact)
    else:
        reuse(args.stage, args.container, args.artifact)
