import { moods } from './catalogue.mjs';
import { rankFaith } from './faith-head.mjs';

// The retriever only sees feelings and original examples. Scripture and song
// lookup happen separately, after the person chooses a card.
const examples = {
  worried: 'I am anxious about tomorrow and cannot stop thinking about what might go wrong.',
  grateful: 'I am thankful for an unexpected kindness, a prayer answered and a gift today.',
  peaceful: 'My mind feels calm. I am at ease and I can finally breathe.',
  lost: 'I feel directionless and cannot see my purpose or where my life is going.',
  tired: 'My energy is gone. I am worn out and in need of a break.',
  sad: 'I am grieving and my heart aches. I feel deeply unhappy.',
  overwhelmed: 'I have too much on my plate and everything is happening all at once.',
  uncertain: 'I am not sure what comes next and I cannot decide between my options.',
  financial: 'I cannot afford groceries and I am struggling to cover rent and bills.',
  lonely: 'I feel alone even in company. I miss having someone to talk to.',
  hopeful: 'I feel joy and optimism about my future and the opportunities ahead.',
  angry: 'I am furious about being treated unfairly and I am struggling with frustration.',
};

const words = {
  worried: /\b(worried|worrying|worry|anxious|anxiety|terrified|scared|afraid|fearful|fear|panic|nervous|uneasy|stressed)\b/g,
  grateful: /\b(grateful|thankful|gratitude|blessed|appreciative|answered prayer)\b/g,
  peaceful: /\b(peaceful|peace|calm|settled|content|relaxed|relieved|at ease|stillness)\b/g,
  lost: /\b(lost(?! (my|a|our|his|her|the) )|directionless|confused|stuck|purpose|no direction)\b/g,
  tired: /\b(tired|exhausted|drained|fatigue|burn(?:t|ed)? out|burnout|worn out|weary|sleepy|exhaustion)\b/g,
  sad: /\b(sad|unhappy|hopeless|grief|grieving|loss|mourning|crying|miserable|heartbroken|heartbreak|broke (?:my|his|her|their) heart|broke up|bereaved|depressed|depression|down|broken|disappointed|died|passed away|lost (?:my|our|a) (?:child|partner|baby|husband|wife|friend|brother|sister|mother|father|mum|mom|dad|grandmother|grandfather))\b/g,
  overwhelmed: /\b(overwhelmed|overwhelming|too much|overloaded|swamped|drowning|under pressure)\b/g,
  uncertain: /\b(uncertain|unsure|undecided|hesitant|waiting|doubt|uncertainty|ungrateful)\b/g,
  financial: /\b(financial|finances|financially|money|poverty|broke(?! (?:my|our|the|a|up|his|her|their|your)\b)|debt|debts|rent|mortgage|bills|lost (?:my|our) (?:job|income)|cannot afford|cant afford|bankrupt|unemployed|eviction)\b/g,
  lonely: /\b(alone|lonely|loneliness|isolated|abandoned|left out|unloved|invisible|disconnected|rejected)\b/g,
  hopeful: /\b(hope|hopeful|joy|joyful|happy|delighted|excited|optimistic|glad|overjoyed)\b/g,
  angry: /\b(angry|anger|furious|unfair|frustrated|frustration|enraged|irritated|annoyed|mad|resentful)\b/g,
};

const normalize = text => String(text ?? '').normalize('NFKC').toLowerCase()
  .replace(/['’]/g, '').replace(/[-‐‑–—]/g, ' ').replace(/\s+/g, ' ').trim();

// Precautionary route to private human-support options, never a diagnosis.
// This English-language check cannot identify every situation.
const needsSupport = text =>
  /\b(suicid(?:e|al)|self harm(?:ing)?|(?:kill|cut|hurt|harm)(?:ing)? myself|end(?:ing)? my life|take my own life|want to die|wish i (?:was|were) dead|(?:dont|do not) want to (?:live|be alive|wake up|exist)|(?:cant|cannot) go on(?: anymore| any more| like this)?|tired of (?:living|life)|better off (?:dead|without me)|wish i (?:wouldnt|didnt) wake up|not safe|in immediate danger)\b/.test(text);

const negate = /\b(?:not|never|arent|isnt|wasnt|dont|didnt|cannot|cant|no longer|without)(?: (?:feel|feeling|that|very|at all|really|so|too|quite|as|be|even|any|a bit)){0,3} $/;
const request = /\b(?:need|want|wish for|long(?:ing)? for|looking for|ask(?:ing)? for|pray(?:ing)? for|seek(?:ing)?|give me)(?: (?:some|a little|a bit of|more|inner|your|gods|to feel|to be)){0,2} $/;
function lexical(text) {
  const explicit = new Map(), excluded = new Set();
  for (const [id, pattern] of Object.entries(words)) {
    for (const hit of text.matchAll(pattern)) {
      const prefix = text.slice(Math.max(0, hit.index - 64), hit.index);
      const next = text.slice(hit.index + hit[0].length);
      // "I need peace" describes a wish. Keep any separate statement of how they feel.
      if (['peaceful', 'hopeful', 'grateful'].includes(id) && request.test(prefix)) {
        if (!explicit.has(id)) excluded.add(id);
        continue;
      }
      if (negate.test(prefix) || /^ (anymore|no longer)\b/.test(next)) {
        excluded.add(id);
        if (hit[0] === 'happy') explicit.set('sad', 3);
      } else {
        excluded.delete(id);
        // Prefer specific phrases and the latest feeling after a contrast.
        explicit.set(id, (text === hit[0] ? 5 : 2) + hit.index / Math.max(1, text.length));
      }
    }
  }
  if (/\bnot (?:so |quite )?sure\b/.test(text)) explicit.set('uncertain', 3);
  if (/\bnot (?:at )?peace\b/.test(text)) excluded.add('peaceful');
  if (/\bungrateful\b/.test(text)) excluded.add('grateful');
  if (/\bhopeless\b/.test(text)) excluded.add('hopeful');
  return { explicit, excluded };
}

// Keep alternatives relevant when the input is just one word and there is
// little context for the model. These are invitations to clarify, not labels.
const nearby = {
  worried: ['overwhelmed', 'uncertain'], grateful: ['peaceful', 'hopeful'],
  peaceful: ['grateful', 'hopeful'], lost: ['uncertain', 'lonely'],
  tired: ['overwhelmed', 'sad'], sad: ['lonely', 'tired'],
  overwhelmed: ['worried', 'tired'], uncertain: ['worried', 'lost'],
  financial: ['worried', 'overwhelmed'], lonely: ['sad', 'lost'],
  hopeful: ['grateful', 'peaceful'], angry: ['overwhelmed', 'sad'],
};

function rank(text, semantic) {
  if (needsSupport(text)) return { options: [], source: 'support' };
  if (!text) return { options: [], source: 'fallback' };
  const { explicit, excluded } = lexical(text);
  const faith = new Map(rankFaith(text).map(x => [x.id, x.score]));
  const scored = moods.map(({ id, label, hint }) => ({
    id, label, hint,
    score: (explicit.get(id) ?? 0) + (semantic?.[id] ?? 0) + (faith.get(id) ?? 0),
  }));
  if (!scored.some(x => x.score > 0)) {
    // Offer a neutral clarification first when neither local model has a signal.
    scored.find(x => x.id === 'uncertain').score = 0.01;
  }
  const choices = scored.filter(x => !excluded.has(x.id)).sort((a, b) => b.score - a.score);
  const closest = choices.shift();
  if (!closest) return { options: [], source: 'fallback' };
  for (const choice of choices) {
    if (nearby[closest.id].includes(choice.id)) choice.score += 0.25;
  }
  choices.sort((a, b) => b.score - a.score);
  const options = [closest, ...choices.slice(0, 2)].map(({ id, label, hint }) => ({ id, label, hint }));
  return { options, source: semantic ? 'model' : 'fallback' };
}

export function fallback(text) {
  return rank(normalize(text));
}

const workerName = 'promises-feelings';
const keys = Object.keys(examples);
function similarity(vectors) {
  const [query, ...anchors] = vectors;
  if (!query?.length || anchors.length !== keys.length) throw Error('Invalid embedding batch');
  return Object.fromEntries(keys.map((id, i) => {
    const anchor = anchors[i];
    const dot = query.reduce((sum, q, j) => sum + q * anchor[j], 0);
    if (!Number.isFinite(dot)) throw Error('Invalid embeddings');
    return [id, Math.min(1, Math.max(0, dot))];
  }));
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
      anchors ??= (await embed(Object.values(examples), mode)).tolist();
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
      ? similarity(await embed([text, ...Object.values(examples)]))
      : await retrieve(text, signal, percent => onProgress?.(percent));
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    // No remote inference or transcript upload on failure.
  }
  signal?.throwIfAborted();
  onProgress?.(100);
  return rank(text, semantic);
}
