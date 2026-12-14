// One recording per worker. Static model assets may be cached, PCM is never persisted.
self.onmessage = async ({ data: samples }) => {
  let last = -1;
  const progress = percent => {
    if (percent <= last) return;
    last = percent;
    self.postMessage({ type: 'progress', percent });
  };
  try {
    progress(1);
    const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');
    env.allowLocalModels = false;
    env.useBrowserCache = typeof caches !== 'undefined';
    env.backends.onnx.wasm.numThreads = 1;
    const loaded = new Map();
    const recognizer = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', {
      revision: '794207fec2761281fe63a23a94b7e9f53a4efbc1',
      device: 'wasm',
      dtype: 'q8',
      progress_callback(event) {
        if (event.status !== 'progress' || !event.file?.endsWith('.onnx')) return;
        loaded.set(event.file, event.loaded);
        const sum = [...loaded.values()].reduce((a, b) => a + b, 0);
        progress(Math.min(84, 5 + Math.floor(79 * sum / 40843851)));
      },
    });
    progress(85);
    const result = await recognizer(samples, { chunk_length_s: 30, stride_length_s: 5 });
    progress(100);
    self.postMessage({ type: 'done', text: result.text });
  } catch {
    self.postMessage({ type: 'error', message: 'On-device transcription is unavailable. Check your connection for the first download, or type instead.' });
  } finally {
    samples.fill(0);
  }
};
