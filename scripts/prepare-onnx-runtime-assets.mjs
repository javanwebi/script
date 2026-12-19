import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const destination = path.join(root, 'public', 'forza-runtime', 'ort');

if (!fs.existsSync(source)) {
  throw new Error('onnxruntime-web is required for the client segmentation worker. Run npm ci first.');
}
const wasmFiles = fs.readdirSync(source).filter((name) => /^ort-wasm.*\.wasm$/.test(name));
if (!wasmFiles.length) throw new Error('onnxruntime-web package is missing its WebAssembly runtime assets.');
fs.mkdirSync(destination, { recursive: true });
for (const file of wasmFiles) fs.copyFileSync(path.join(source, file), path.join(destination, file));
console.log(`Prepared ${wasmFiles.length} ONNX Runtime WebAssembly asset(s).`);
