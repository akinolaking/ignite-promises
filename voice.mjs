// The only data handed off for recognition is mono PCM in a same-origin worker.
// Microphone access must be requested from a user gesture on a secure origin.
const RATE = 16000;
const LIMIT = 60;
const cancelled = () => new DOMException('Recording cancelled.', 'AbortError');
const unsupported = () => new Error('Voice is unavailable in this browser. Please type instead.');

function validate(samples) {
  if (!(samples instanceof Float32Array) || samples.length > RATE * LIMIT) {
    throw new Error('Choose a recording of up to one minute.');
  }
  // Avoid asking Whisper to generate text for silence, one click or a brief tap.
  let voiced = 0;
  const size = RATE / 50;
  for (let i = 0; i + size <= samples.length; i += size) {
    let energy = 0;
    for (let j = i; j < i + size; j++) energy += samples[j] ** 2;
    if (energy / size > 0.000009) voiced++;
  }
  if (voiced < 6) throw new Error('No clear speech detected. Please try again or type instead.');
}

export async function startVoice({ onLevel, onLimit, onError, signal } = {}) {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (signal?.aborted) throw cancelled();
  if (!globalThis.isSecureContext || !globalThis.navigator?.mediaDevices?.getUserMedia ||
      !Context || !Offline || !globalThis.MediaRecorder || !globalThis.Worker) throw unsupported();

  const context = new Context();
  let stream, recorder, source, meter, limit, monitor, rejectStop;
  let state = 'opening';
  let released = false;
  const chunks = [];
  function release() {
    if (released) return;
    released = true;
    clearTimeout(limit);
    clearInterval(monitor);
    source?.disconnect();
    meter?.disconnect();
    stream?.getTracks().forEach(track => track.stop());
    if (context.state !== 'closed') context.close().catch(() => {});
  }
  function clear() {
    signal?.removeEventListener('abort', cancel);
    globalThis.removeEventListener?.('pagehide', cancel);
    chunks.length = 0;
    if (recorder) recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
  }
  function cancel() {
    if (state === 'cancelled' || state === 'finished') return;
    state = 'cancelled';
    clear();
    if (recorder?.state === 'recording') recorder.stop();
    release();
    rejectStop?.(cancelled());
  }
  function fail() {
    if (state !== 'recording' && state !== 'ending') return;
    const err = new Error('Recording interrupted. Please try again or type instead.');
    state = 'finished';
    clear();
    release();
    if (rejectStop) rejectStop(err);
    else onError?.(err);
  }
  async function stop() {
    if (state !== 'recording') throw cancelled();
    state = 'ending';
    try {
      // The last encoded bytes arrive asynchronously. Release the microphone now.
      await new Promise((resolve, reject) => {
        rejectStop = reject;
        recorder.onstop = () => resolve();
        recorder.stop();
        release();
      });
      if (state === 'cancelled') throw cancelled();
      const blob = new Blob(chunks, { type: recorder.mimeType });
      chunks.length = 0;
      if (!blob.size) throw new Error('No audio captured. Please try again.');
      const decoder = new Offline(1, 1, RATE);
      const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
      if (state === 'cancelled') throw cancelled();
      const audio = new Float32Array(Math.min(decoded.length, RATE * LIMIT));
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        const samples = decoded.getChannelData(c);
        for (let i = 0; i < audio.length; i++) audio[i] += samples[i] / decoded.numberOfChannels;
      }
      validate(audio);
      return audio;
    } finally {
      if (state === 'ending') release();
      state = 'finished';
      clear();
    }
  }
  try {
    signal?.addEventListener('abort', cancel, { once: true });
    globalThis.addEventListener?.('pagehide', cancel, { once: true });
    context.resume().catch(() => {}); // Metering is optional if the OS restricts playback.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true }, video: false,
    });
    if (state === 'cancelled') {
      stream.getTracks().forEach(track => track.stop());
      throw cancelled();
    }
    source = context.createMediaStreamSource(stream);
    meter = context.createAnalyser();
    meter.fftSize = 1024;
    source.connect(meter);
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = fail;
    recorder.onstop = fail;
    stream.getAudioTracks().forEach(track => track.addEventListener('ended', fail, { once: true }));
    recorder.start();
    state = 'recording';
    if (onLevel) {
      const buf = new Float32Array(meter.fftSize);
      monitor = setInterval(() => {
        meter.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((v, n) => v + n * n, 0) / buf.length);
        onLevel(Math.min(1, rms * 8));
      }, 65);
    }
    limit = setTimeout(() => {
      try { onLimit?.(); } finally { if (state === 'recording') cancel(); }
    }, LIMIT * 1000);
    return { stop, cancel };
  } catch (err) {
    cancel();
    if (err.name === 'NotAllowedError') throw new Error('Microphone permission is off. Allow it in browser settings or type instead.');
    throw err;
  }
}

// Consumes the input buffer. Ending the worker also frees the ONNX session.
export async function transcribe(samples, { onProgress, signal } = {}) {
  let worker;
  try {
    if (signal?.aborted) throw cancelled();
    validate(samples);
    if (!globalThis.Worker || !globalThis.WebAssembly) throw unsupported();
    worker = new Worker(new URL('./speech-worker.mjs', import.meta.url), { type: 'module' });
    return await new Promise((resolve, reject) => {
      const abort = () => finish(cancelled());
      const timeout = setTimeout(() => finish(new Error('Voice took too long. Try again or type instead.')), 180000);
      function finish(error, text) {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        globalThis.removeEventListener?.('pagehide', abort);
        if (error) reject(error);
        else resolve(text);
      }
      signal?.addEventListener('abort', abort, { once: true });
      globalThis.addEventListener?.('pagehide', abort, { once: true });
      worker.onerror = worker.onmessageerror = () => finish(unsupported());
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress?.(data.percent);
        else if (data.type === 'done' && data.text?.trim()) finish(null, data.text.trim());
        else finish(new Error(data.message || 'No speech recognised. Please try again or type instead.'));
      };
      try { worker.postMessage(samples, [samples.buffer]); }
      catch (err) { finish(err); }
    });
  } finally {
    worker?.terminate();
    if (samples instanceof Float32Array && samples.byteLength) samples.fill(0);
  }
}
