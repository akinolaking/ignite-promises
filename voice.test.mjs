import test from 'node:test';
import assert from 'node:assert/strict';
import { startVoice, transcribe } from './web/voice/index.mjs';

function replace(t, target, key, value) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, configurable: true });
  t.after(() => descriptor ? Object.defineProperty(target, key, descriptor) : delete target[key]);
}

function fakeMic(t, provide) {
  const actions = { stops: 0, closes: 0 };
  const track = { stop() { actions.stops++; }, addEventListener() {} };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  replace(t, globalThis, 'isSecureContext', true);
  replace(t, globalThis, 'Worker', class {});
  replace(t, globalThis, 'AudioContext', class {
    state = 'running';
    async close() { this.state = 'closed'; actions.closes++; }
    async resume() {}
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { disconnect() {} }; }
  });
  replace(t, globalThis, 'OfflineAudioContext', class {
    constructor(ch, frames, rate) { assert.equal(rate, 16000); }
    async decodeAudioData() {
      return { length: 20000, numberOfChannels: 2, getChannelData: i => new Float32Array(20000).fill(i ? 0.5 : 0) };
    }
  });
  replace(t, globalThis, 'MediaRecorder', class {
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['fake encoded audio']) });
        this.onstop?.();
      });
    }
  });
  replace(t, globalThis.navigator, 'mediaDevices', { getUserMedia: provide || (async () => stream) });
  return { stream, actions };
}

test('stop releases microphone before decoding and averages both channels', async t => {
  const { actions } = fakeMic(t);
  const handle = await startVoice();
  const result = handle.stop();
  assert.deepEqual(actions, { stops: 1, closes: 1 });
  const samples = await result;
  assert.equal(samples.length, 20000);
  assert.ok(samples.every(x => x === 0.25));
  await assert.rejects(handle.stop(), { name: 'AbortError' });
});

test('cancel and one-minute limit always stop hardware', async t => {
  const { actions } = fakeMic(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let hits = 0;
  const handle = await startVoice({ onLimit: () => hits++ });
  t.mock.timers.tick(59999);
  assert.equal(hits, 0);
  t.mock.timers.tick(1);
  assert.equal(hits, 1);
  handle.cancel();
  assert.deepEqual(actions, { stops: 1, closes: 1 });
});

test('a delayed permission grant after cancellation releases the late stream', async t => {
  let grant;
  const { stream, actions } = fakeMic(t, () => new Promise(resolve => { grant = resolve; }));
  const controller = new AbortController();
  const capture = startVoice({ signal: controller.signal });
  controller.abort();
  grant(stream);
  await assert.rejects(capture, { name: 'AbortError' });
  assert.deepEqual(actions, { stops: 1, closes: 1 });
});

test('permission denial gives a type alternative', async t => {
  const { actions } = fakeMic(t, async () => { throw new DOMException('', 'NotAllowedError'); });
  await assert.rejects(startVoice(), /type instead/);
  assert.equal(actions.closes, 1);
});

test('silence, clicks and long recordings rejected before model load', async () => {
  const quiet = new Float32Array(16000);
  quiet[80] = 1;
  await assert.rejects(transcribe(quiet), /No clear speech/);
  assert.equal(quiet[80], 0);
  await assert.rejects(transcribe(new Float32Array(960001)), /one minute/);
});

test('transcription transfers PCM into worker, reports progress, trims text and terminates', async t => {
  let terminated = false;
  let progress;
  replace(t, globalThis, 'Worker', class {
    constructor(url, options) {
      assert.equal(url.pathname.endsWith('/speech-worker.mjs'), true);
      assert.equal(options.type, 'module');
    }
    postMessage(input, transfer) {
      assert.equal(input.buffer, transfer[0]);
      structuredClone(input, { transfer });
      this.onmessage({ data: { type: 'progress', percent: 85 } });
      this.onmessage({ data: { type: 'done', text: '  I feel uncertain. ' } });
    }
    terminate() { terminated = true; }
  });
  const audio = new Float32Array(8000).fill(0.25);
  const result = await transcribe(audio, { onProgress: n => { progress = n; } });
  assert.equal(result, 'I feel uncertain.');
  assert.equal(terminated, true);
  assert.equal(audio.byteLength, 0);
  assert.equal(progress, 85);
});

test('aborting an in-flight inference stops worker and clears audio', async t => {
  let terminated = false;
  replace(t, globalThis, 'Worker', class {
    postMessage() {}
    terminate() { terminated = true; }
  });
  const controller = new AbortController();
  const audio = new Float32Array(8000).fill(0.25);
  const pending = transcribe(audio, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(terminated, true);
  assert.ok(audio.every(x => !x));
});
