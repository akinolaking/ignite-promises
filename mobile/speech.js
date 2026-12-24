import { AppState } from 'react-native';
import * as recording from 'expo-audio';
import {microphonePermission} from './microphonePermission.mjs';
const { AudioModule } = recording;
import {VoiceNotice,modelPath} from './voiceInstall';
import { initWhisper, installJsi } from 'whisper.rn/index';

const RATE = 16000;
const LIMIT = 60;
const NO_SPEECH = 'No clear speech detected. Try again or type your check-in.';
const UNAVAILABLE = 'Voice is unavailable. Please type instead.';
let busy = false;

// whisper.rn 0.7.4's native requireAudioBufferArgument decodes signed PCM16.
// Keep samples in memory only. Android may fall back to a different hardware rate.
/** @param {AbortSignal} signal @param {(stop: () => void) => void} onReady */
async function capture(signal, onReady) {
  const stream = new AudioModule.AudioStream({ sampleRate: RATE, channels: 1, encoding: 'int16' });
  const pcm = new Int16Array(RATE * LIMIT);
  let length = 0, phase = 0, sum = 0, count = 0, interrupted = false;
  let stop = () => {};
  const finished = new Promise(resolve => { stop = () => resolve(null); });
  let timer, bufferSub, statusSub;
  try {
    bufferSub = stream.addListener('audioStreamBuffer', ({ data, sampleRate, channels }) => {
      if (signal.aborted || length === pcm.length) return;
      if (channels !== 1 || !(sampleRate > 0)) {
        interrupted = true;
        stop();
        return;
      }
      const input = new Int16Array(data);
      if (sampleRate === RATE) {
        const chunk = input.subarray(0, pcm.length - length);
        pcm.set(chunk, length);
        length += chunk.length;
      } else {
        // Average each source interval, carrying fractional frames across buffers.
        for (let i = 0; i < input.length && length < pcm.length; i++) {
          sum += input[i];
          count++;
          phase += RATE;
          if (phase < sampleRate) continue;
          while (phase >= sampleRate && length < pcm.length) {
            pcm[length++] = sum / count;
            phase -= sampleRate;
          }
          sum = count = 0;
        }
      }
      input.fill(0);
      if (length === pcm.length) stop();
    });
    statusSub = stream.addListener('audioStreamStatus', ({ isStreaming }) => {
      if (!isStreaming) { interrupted = true; stop(); }
    });
    signal.addEventListener('abort', stop, { once: true });
    await stream.start();
    if (signal.aborted) return;
    timer = setTimeout(stop, LIMIT * 1000);
    onReady(stop);
    await finished;
    if (signal.aborted) return;
    if (interrupted) throw new VoiceNotice('Recording interrupted. Please try again.');
    // Reject silence and incidental clicks before running Whisper.
    let voiced = 0;
    for (let i = 0; i + 320 <= length && voiced < 6; i += 320) {
      let energy = 0;
      for (let j = i; j < i + 320; j++) energy += pcm[j] ** 2;
      if (energy / 320 > 100 ** 2) voiced++;
    }
    if (voiced < 6) throw new VoiceNotice(NO_SPEECH);
    return pcm.slice(0, length);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    bufferSub?.remove();
    statusSub?.remove();
    pcm.fill(0);
    try { stream.stop(); } finally { stream.release(); }
  }
}

/**
 * @param {{
 *   signal?: AbortSignal,
 *   onProgress: (message: string) => void,
 *   onReady: (stop: () => void) => void,
 *   onText: (text: string) => void,
 *   onPermission?: (pending:boolean) => void,
 *   onError: (error: Error) => void
 * }} callbacks
 */
export async function listen({ onProgress, onReady, onText, onError, signal, onPermission }) {
  if (signal?.aborted) return;
  if (busy) return onError(Error('Voice is still in use. Try again in a moment.'));
  busy = true;
  const session = new AbortController();
  const cancel = () => session.abort();
  /** @type {(message: string) => void} */
  const progress = message => { if (!session.signal.aborted) onProgress(message); };
  signal?.addEventListener('abort', cancel, { once: true });
  let appState, context, audio, text, failure;
  try {
    progress('Getting voice ready…');
    // Fail before permission or download if this is Expo Go or an outdated build.
    await installJsi();
    if (session.signal.aborted) return;
    let permission;
    onPermission?.(true);
    try { permission = await microphonePermission(recording, AppState, session.signal); }
    finally { onPermission?.(false); }
    if (session.signal.aborted) return;
    if (!permission.granted) throw new VoiceNotice('Allow microphone access in Settings or type your check-in.');
    appState = AppState.addEventListener('change', state => {
      if (state === 'background') cancel();
    });
    if (AppState.currentState === 'background') cancel();
    if (!session.signal.aborted) {
      const filePath = await modelPath(session.signal, progress);
      if (!session.signal.aborted) {
        progress('Preparing to listen…');
        context = await initWhisper({ filePath, useGpu: false, useCoreMLIos: false });
      }
    }
    if (context && !session.signal.aborted) audio = await capture(session.signal, onReady);
    if (context && audio && !session.signal.aborted) {
      progress('Transcribing on this device…');
      if (session.signal.aborted) return;
      const job = context.transcribeData(audio.buffer, {
        language: 'en',
        onProgress: n => progress(`Transcribing on this device · ${Math.round(n)}%`),
      });
      const stop = () => { job.stop().catch(() => {}); };
      session.signal.addEventListener('abort', stop, { once: true });
      try {
        const result = await job.promise;
        text = result.result.trim();
        if (result.isAborted || !text || /^\[.*\]$/.test(text)) throw new VoiceNotice(NO_SPEECH);
      } finally {
        session.signal.removeEventListener('abort', stop);
      }
    }
  } catch (error) {
    failure = error;
  } finally {
    audio?.fill(0);
    if (context) await context.release().catch(() => {});
    signal?.removeEventListener('abort', cancel);
    appState?.remove();
    busy = false;
  }
  if (signal?.aborted) return;
  if (session.signal.aborted) onError(Error('Voice stopped when Promises went into the background.'));
  else if (failure || !text) onError(failure instanceof VoiceNotice ? failure : Error(UNAVAILABLE));
  else onText(text);
}
