import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("driver", Path(__file__).with_name("deploy-website-frontend.py"))
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)

class FastRelease(unittest.TestCase):
    def test_scope(self):
        self.assertEqual(d.compatible(["src/components/portal/CustomerOperationalPanel.tsx", "crm/server.ts", "tests/portal.test.ts"]), [])
        self.assertEqual(d.compatible(["server.ts", "package-lock.json", "src/types.ts", "public/logo.png"]), ["server.ts", "package-lock.json", "src/types.ts", "public/logo.png"])

    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            dist = root / "dist"
            (dist / "assets").mkdir(parents=True)
            (dist / "assets/app-hash.js").write_text("ok")
            (dist / "index.html").write_text("<html>ok</html>")
            pub = root / "public"
            (pub / "assets").mkdir(parents=True)
            (pub / "assets/old.png").write_bytes(b"old")
            (dist / "assets/old.png").write_bytes(b"old")
            out = root / "out"
            d.pack(dist, out, "a"*40, pub)
            self.assertFalse((out / "assets/old.png").exists())
            archive = root / "out.zip"
            with zipfile.ZipFile(archive, "w") as z:
                for file in out.rglob("*"):
                    if file.is_file():
                        z.write(file, file.relative_to(out))
            target = root / "extract"
            target.mkdir()
            files = d.extract(archive, target, "a"*40)
            self.assertEqual(set(files), {"index.html", "assets/app-hash.js"})
            with self.assertRaisesRegex(RuntimeError, "REVISION_MISMATCH"):
                d.extract(archive, root / "other", "b"*40)

    def test_traversal(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            archive = root / "bad.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr("../bad", "bad")
            with self.assertRaisesRegex(RuntimeError, "UNSAFE_ZIP_MEMBER"):
                d.extract(archive, root, "a"*40)

    def test_bad_digest(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            archive = root / "bad.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr("index.html", "index")
                z.writestr("assets/app.js", "js")
                z.writestr("manifest.json", json.dumps({"format": 1, "revision": "a"*40, "files": {"index.html":"0"*64, "assets/app.js":"0"*64}}))
            with self.assertRaisesRegex(RuntimeError, "FILE_DIGEST_MISMATCH"):
                d.extract(archive, root, "a"*40)

if __name__ == "__main__":
    unittest.main()
