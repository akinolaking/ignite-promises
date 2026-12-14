// Generate fixed 384-d training vectors with the app's q8 MiniLM revision.
// Called by semantic.py. Standard input contains only the authored examples.
// All model inference runs locally. The first run downloads model assets.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { pipeline, env } = require('@huggingface/transformers');
if (env.version !== '3.8.1') throw Error('Install @huggingface/transformers@3.8.1 for training.');
const model = 'Xenova/all-MiniLM-L6-v2';
const revision = '751bff37182d3f1213fa05d7196b954e230abad9';
env.allowLocalModels = false;
const rows = JSON.parse(readFileSync(0,'utf8'));
const embed = await pipeline('feature-extraction', model, {
  revision, device:'cpu', dtype:'q8', session_options:{intraOpNumThreads:1,interopNumThreads:1}
});
try {
  const digest = createHash('sha256').update(readFileSync(join(env.cacheDir, model, revision, 'onnx', 'model_quantized.onnx'))).digest('hex');
  if (digest !== 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1') throw Error('Unexpected MiniLM weights');
  const vectors = [];
  for (const raw of rows) {
    const text = raw.normalize('NFKC').toLowerCase().replace(/['’]/g,'')
      .replace(/[-‐‑–—]/g,' ').replace(/\s+/g,' ').trim();
    // Encode independently as at inference, including during evaluation.
    const x = await embed([text], {pooling:'mean', normalize:true});
    const v = Array.from(x.data);
    if (v.length !== 384 || !v.every(Number.isFinite)) throw Error('Invalid embedding');
    vectors.push(v);
  }
  process.stdout.write(JSON.stringify({ model, revision, digest, vectors }));
} finally {
  await embed.dispose();
}
