import importlib.util
from pathlib import Path
import tempfile
import tarfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("driver", Path(__file__).with_name("unpack-website-build.py"))
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)

class BuildArtifact(unittest.TestCase):
    def test_scope(self):
        for path in ["../etc/passwd", "/etc/passwd", "dist/../server.ts", "server.ts", "dist//bad"]:
            self.assertFalse(d.allowed(path))
        self.assertTrue(d.allowed("dist/index.html"))
        self.assertTrue(d.allowed("node_modules/.bin/tsx"))

    def test_roundtrip_and_refusal(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "ci"
            source.mkdir()
            for name in ("dist/index.html", "dist/forza-runtime/stt/vosk.js", "dist/models/u2netp.onnx", "dist/forza-runtime/ort/ort-wasm-simd.wasm", "node_modules/tsx/package.json", "src/assets/IMAGESITE/mobile/a.webp"):
                p = source / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text("test")
            tar = root / "build.tar.gz"
            with tarfile.open(tar, "w:gz") as t:
                for name in ("dist", "node_modules", "src/assets/IMAGESITE/mobile"):
                    t.add(source / name, arcname=name)
            manifest = root / "manifest.json"
            d.make_manifest(source, tar, "a"*40, manifest)
            archive = root / "build.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.write(tar, "build.tar.gz")
                z.write(manifest, "manifest.json")
            stage = root / "stage"
            stage.mkdir()
            with self.assertRaisesRegex(RuntimeError,"BUILD_ZIP_SHA256_MISMATCH"):
                d.unpack(archive, "0"*64, "a"*40, stage)
            d.unpack(archive, d.digest(archive), "a"*40, stage)
            self.assertEqual((stage / "dist/index.html").read_text(), "test")
            other = root / "other"
            mobile = other / "src/assets/IMAGESITE/mobile"
            mobile.mkdir(parents=True)
            (mobile / "a.webp").write_text("different")
            with self.assertRaisesRegex(RuntimeError,"OWNER_MOBILE_ASSETS_DIFFER"):
                d.unpack(archive, d.digest(archive), "a"*40, other)

if __name__ == "__main__":
    unittest.main()
