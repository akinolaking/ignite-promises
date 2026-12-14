import { alternatives } from './modules/recommendations/index.mjs';
import { examples, normalize, needsSupport, rank, semanticScores } from './modules/checkin/index.mjs';
export { fallback } from './modules/checkin/index.mjs';

const workerName = 'promises-feelings';
const keys = Object.keys(examples);
const situations = [...Object.values(examples), ...keys.map(id => alternatives[id].context)];
function similarity(vectors) {
  const [query, ...anchors] = vectors;
  if (!query?.length || anchors.length !== keys.length * 2) throw Error('Invalid embedding batch');
  // The trained head runs on the same vector, without another model download.
  // Short test vectors exercise cosine matching independently of that layer.
  const trained = query.length === 384 ? semanticScores(query) : null;
  const preferences = {};
  const dot = anchor => {
    const score = query.reduce((sum, q, j) => sum + q * anchor[j], 0);
    if (!Number.isFinite(score)) throw Error('Invalid embeddings');
    return Math.min(1, Math.max(0, score));
  };
  const scores = Object.fromEntries(keys.map((id, i) => {
    const first = dot(anchors[i]), second = dot(anchors[i + keys.length]);
    // Only prefer the more specific prayer when it clearly fits.
    if (second > 0.47 && second - first > 0.09) preferences[id] = true;
    else if (first - second > 0.09) preferences[id] = false;
    return [id, trained ? 0.6 * trained[id] + 0.4 * first : first];
  }));
  return {scores, preferences};
}

// A module worker keeps WASM off the rendering thread. The message never
// leaves this device. Only fixed runtime, tokenizer and model URLs are fetched.
if (typeof WorkerGlobalScope !== 'undefined' && self.name === workerName) {
  let embed, anchors;
  self.onmessage = async ({ data: { id, text } }) => {
    try {
      if (!embed) {
        const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');
        env.allowLocalModels = false;
        env.useBrowserCache = typeof caches !== 'undefined';
        env.backends.onnx.wasm.numThreads = 1;
        embed = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
          revision: '751bff37182d3f1213fa05d7196b954e230abad9',
          device: 'wasm', dtype: 'q8',
          progress_callback(e) {
            if (e.status === 'progress' && e.file?.endsWith('.onnx') && e.total) {
              self.postMessage({ id, progress: Math.min(80, Math.round(80 * e.loaded / e.total)) });
            }
          },
        });
      }
      const mode = { pooling: 'mean', normalize: true };
      anchors ??= (await embed(situations, mode)).tolist();
      self.postMessage({ id, progress: 90 });
      const [query] = (await embed([text], mode)).tolist();
      self.postMessage({ id, result: similarity([query, ...anchors]) });
    } catch {
      self.postMessage({ id, error: true });
    }
  };
}

let worker, sequence = 0, active, idle;
const stop = () => {
  worker?.terminate();
  worker = undefined;
  clearTimeout(idle);
};

function retrieve(text, signal, progress) {
  clearTimeout(idle);
  worker ??= new Worker(import.meta.url, { type: 'module', name: workerName });
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    function finish(result, error) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      active = undefined;
      worker.onmessage = worker.onerror = null;
      if (error) {
        stop();
        reject(error);
      } else {
        idle = setTimeout(stop, 60000);
        resolve(result);
      }
    }
    const cancel = () => finish(null, new DOMException('Cancelled', 'AbortError'));
    const unavailable = () => finish(null, Error('Offline model unavailable'));
    const timer = setTimeout(unavailable, 18000);
    active = cancel;
    signal?.addEventListener('abort', cancel, { once: true });
    worker.onerror = unavailable;
    worker.onmessage = ({ data }) => {
      if (data.id !== id) return;
      if (data.error) unavailable();
      else if (data.result) finish(data.result);
      else progress(data.progress);
    };
    try { worker.postMessage({ id, text }); } catch { unavailable(); }
  });
}

export async function suggest(input, { onProgress, signal, embed } = {}) {
  signal?.throwIfAborted();
  // A new check-in supersedes any previous worker, even on the support path.
  active?.();
  const text = normalize(input);
  if (!text || needsSupport(text)) return rank(text);
  onProgress?.(0);
  signal?.throwIfAborted();
  let semantic;
  try {
    // The injection point exercises ranking offline without downloading model weights.
    semantic = embed
      ? similarity(await embed([text, ...situations]))
      : await retrieve(text, signal, percent => onProgress?.(percent));
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    // No remote inference or transcript upload on failure.
  }
  signal?.throwIfAborted();
  onProgress?.(100);
  const result = rank(text, semantic?.scores);
  if (semantic) result.preferences = semantic.preferences;
  return result;
}
