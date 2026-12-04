import fs from 'node:fs';
import path from 'node:path';

const srcDir = path.resolve('node_modules/openwakeword-wasm-browser/models');
const destDir = path.resolve('public/openwakeword/models');
const files = [
  'melspectrogram.onnx',
  'embedding_model.onnx',
  'silero_vad.onnx',
  'hey_jarvis_v0.1.onnx',
];

if (!fs.existsSync(srcDir)) {
  console.warn('[sync-wakeword-assets] openwakeword-wasm-browser models folder not found, skipping');
  process.exit(0);
}

fs.mkdirSync(destDir, { recursive: true });
for (const file of files) {
  const from = path.join(srcDir, file);
  const to = path.join(destDir, file);
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, to);
  }
}
console.log('[sync-wakeword-assets] Synced base ONNX models to public/openwakeword/models');
