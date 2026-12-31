import importlib.util
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("builder", Path(__file__).with_name("build-site-scoped-bundle.py"))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

class ScopeTests(unittest.TestCase):
    def test_quote_only(self):
        self.assertEqual(builder.classify([("M", "api/portal.ts"), ("M", "tests/portal-quote-workflow.test.ts")]), ["api/portal.ts"])

    def test_fail_closed(self):
        for status, path in [("M", "package-lock.json"), ("M", "src/App.tsx"), ("M", "supabase/migrations/x.sql"), ("M", "crm/server.ts"), ("D", "api/portal.ts"), ("A", "api/portal.ts"), ("M", "server.ts"), ("M", "ops/deploy-single-port-vps.sh")]:
            with self.subTest(path=path, status=status):
                with self.assertRaises(ValueError):
                    builder.classify([(status, path), ("M", "server/db/repository.ts")])

    def test_real_git_bundle(self):
        old = os.getcwd()
        with tempfile.TemporaryDirectory() as tmp:
            try:
                os.chdir(tmp)
                def git(*args):
                    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL).decode().strip()
                git("init")
                git("config", "user.email", "test@example.invalid")
                git("config", "user.name", "Test")
                Path("api").mkdir()
                path = Path("api/portal.ts")
                path.write_bytes(b"old")
                git("add", ".")
                git("commit", "-m", "base")
                base = git("rev-parse", "HEAD")
                path.write_bytes(b"new")
                git("add", ".")
                git("commit", "-m", "target")
                target = git("rev-parse", "HEAD")
                bundle = Path("bundle.zip")
                builder.build(base, target, bundle)
                with zipfile.ZipFile(bundle) as z:
                    self.assertEqual(set(z.namelist()), {"manifest.json", "payload/api/portal.ts"})
                    manifest = json.loads(z.read("manifest.json"))
                    self.assertFalse(manifest["deployable"])
                    self.assertEqual(manifest["base"], base)
                    self.assertEqual(manifest["target"], target)
                    self.assertEqual(manifest["files"][0]["base_sha256"], hashlib.sha256(b"old").hexdigest())
                    self.assertEqual(manifest["files"][0]["sha256"], hashlib.sha256(b"new").hexdigest())
                    self.assertEqual(z.read("payload/api/portal.ts"), b"new")
                with self.assertRaises(FileExistsError):
                    builder.build(base, target, bundle)
                with self.assertRaises(subprocess.CalledProcessError):
                    builder.build(target, base, Path("reverse.zip"))
            finally:
                os.chdir(old)

if __name__ == "__main__":
    unittest.main()
