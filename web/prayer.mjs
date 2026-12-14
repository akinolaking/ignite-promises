import { getMedia } from './shared/request.mjs';
import { moods, readings, preparePrayer, prayerContext, songSuggestions, resolveMedia } from '../modules/recommendations/index.mjs';
export { preparePrayer, songSuggestions } from '../modules/recommendations/index.mjs';

// Optional browser-managed inference. Never fetch executable code, send text
// to a remote provider, or start a model download during page render.
const options = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }]
};
const instructions = [
  'Write one original first-person Christian prayer in plain English.',
  'Use 25 to 65 words addressed to God. End with Amen.',
  'Reflect the given feeling and theme, and follow the prayer practice of Jesus or his disciples.',
  'Do not quote, cite or invent Scripture, invent details, predict outcomes, diagnose, advise or speak for God.',
  'Return only the prayer.'
].join(' ');

function draftSafe(value) {
  return typeof value === 'string' && value.length <= 550 &&
    /^[\p{L}\p{M}\s,.’'!?–—-]+$/u.test(value) &&
    !/\b(?:https?|www|scripture says|the bible says|god says|thus says|you must|you should|i declare|i decree|i command|guarantee\w*|promis(?:e[sd]?|ing)|will (?:always |surely )?(?:heal|receive|cure|restore|win|succeed|prosper|provide|get)|punish\w*|curse\w*|deserve|diagnos\w*|depression|depressed|anxiety disorder|cured|medication|therapy|harm|kill|suicide|die|donat\w*|tithe|payment|bank account|shame on)\b/i.test(value);
}

export function screenPrayer(value, previous) {
  if (!draftSafe(value)) return false;
  const normalized = value.trim().toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  const count = normalized.split(' ').length;
  const repeated = [previous, ...readings.map(item => item.prayer)].some(line =>
    String(line).toLowerCase().replace(/[^a-z]+/g,' ').trim() === normalized);
  return count >= 25 && count <= 65 && !repeated &&
    /^(?:dear |my |loving |merciful |heavenly |gracious |almighty |holy )*(?:father|god|lord|jesus)\b/i.test(value) &&
    /\b(?:me|my|I)\b/i.test(value) && /\bamen[.!]?$/i.test(value);
}

async function localDraft(model, task, content, signal, progress) {
  signal?.throwIfAborted();
  let session;
  try {
    session = await model.create({
      ...options, signal, initialPrompts: [{role:'system', content:task}],
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', event => {
          if (!signal?.aborted && Number.isFinite(event.loaded)) {
            progress?.(Math.round(Math.max(0, Math.min(1,event.loaded)) * 100));
          }
        });
      }
    });
    signal?.throwIfAborted();
    const result = await session.prompt(JSON.stringify(content), { signal });
    signal?.throwIfAborted();
    return typeof result === 'string' ? result.trim().replace(/\s+/g, ' ') : '';
  } finally {
    session?.destroy?.();
  }
}

export async function generatePrayer(selection, { model=globalThis.LanguageModel, signal, progress }={}) {
  const context = prayerContext(selection);
  const result = await localDraft(model, instructions, context, signal, progress);
  if (!screenPrayer(result, selection.prayer)) return null;
  return { prayer: result, prayerSource: 'On-device AI draft', prayerPattern: context.example };
}

// Recaps are requested by a Pro member. Avoid triggering a hidden download
// and allow only aggregate counts with a known label through the boundary.
export async function recap({counts, signal, model=globalThis.LanguageModel}={}) {
  try {
    const approved = moods.flatMap(({id, label}) => {
      const n = counts?.[id];
      return Number.isInteger(n) && n > 0 && n <= 366 ? [{label,count:n}] : [];
    });
    if (!approved.length || !model || await model.availability(options) !== 'available') return '';
    const timeout = globalThis.AbortSignal?.timeout?.(45000);
    const requestSignal = timeout && signal && globalThis.AbortSignal.any ? AbortSignal.any([signal,timeout]) : signal || timeout;
    const result = await localDraft(model, 'Use only the supplied feeling counts. Write one gentle English observation and one question about the feelings the person recorded. Use fewer than forty words. No dates, numbers, advice, predictions, diagnoses, causes or religious claims.', approved, requestSignal);
    if (!draftSafe(result) || !result.endsWith('?') || result.split(' ').length > 40) return '';
    if (!approved.some(({label}) => result.toLowerCase().includes(label.toLowerCase()))) return '';
    return result;
  } catch { return ''; }
}

// Spotify metadata is resolved after the member expands the list. The
// authenticated transport receives a fixed public reading ID, never the topic,
// personal text, transcript or prayer. Keep search links available offline.
export function mountSongs(list, media, request=getMedia) {
  if (!list) return () => {};
  const initial = list.querySelector('a.song');
  if (!initial) return () => {};
  const template = initial.cloneNode(true);
  const stop = new AbortController();
  let current = '', group;
  const display = (anchor, song) => {
    anchor.href = song.spotifyUrl;
    anchor.querySelector('b').textContent = song.song;
    anchor.querySelector('em').textContent = song.artist + ' · Spotify';
  };
  function onOpen() {
    if (!list.open || stop.signal.aborted) return;
    const songs = songSuggestions(media);
    const key = songs.map(item=>item.key).join(',');
    if (key === current) return;
    current = key;
    group?.abort();
    group = new AbortController();
    const {signal} = group;
    for (const link of list.querySelectorAll('a.song')) link.remove();
    for (const song of songs) {
      const anchor = template.cloneNode(true);
      display(anchor, song);
      list.append(anchor);
      resolveMedia(song, path => request(path,signal)).then(resolved => {
        if (signal.aborted || !list.contains(anchor)) return;
        if (/^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(resolved.spotifyUrl)) {
          display(anchor,resolved);
        }
      }).catch(() => {}); // Switching readings can cancel the request.
    }
  }
  list.addEventListener('toggle', onOpen);
  onOpen();
  return () => {
    stop.abort();
    group?.abort();
    list.removeEventListener('toggle',onOpen);
  };
}

export function mountPrayer(root, media, model=globalThis.LanguageModel) {
  if (!root) return;
  const doc = root.ownerDocument;
  const songs = root.closest('.readingDetails')?.querySelector('.journal-songs');
  const stopSongs = mountSongs(songs,media);
  const el = (tag, cls, text='') => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text;
    return node;
  };
  const action = (label, onClick) => {
    const button = el('button','inline',label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  };
  let disposed = false, active, availability = '', savedFocus;
  const prayer = el('p');
  const label = el('span','credit');
  const status = el('span','credit');
  status.setAttribute('role', 'status');
  prayer.setAttribute('aria-live','polite');
  const actions = el('div','between');
  actions.style.flexWrap = 'wrap';
  const renew = action('Another prayer', () => {
    update(preparePrayer(media,'',{ previous:media.prayer }));
    renew.focus();
  });
  const modelButton = action('Draft with AI', run);
  modelButton.hidden = true;
  const clearTopic = action('Leave out this topic', () => {
    update(preparePrayer(media,'',{previous:media.prayer,clearTopic:true}));
    if (songs?.open) songs.dispatchEvent(new doc.defaultView.Event('toggle'));
    renew.focus();
  });
  const edit = action('Edit', () => {
    if (active) return;
    const area = el('textarea');
    area.setAttribute('aria-label','Edit this prayer');
    area.autocomplete = 'off';
    area.spellcheck = false;
    area.rows = 6;
    area.maxLength = 700;
    area.style.width = '100%';
    area.value = media.prayer;
    const done = action('Use my words', () => {
      if (!area.value.trim() || area.value.length > 700) {
        status.textContent = 'Write between 1 and 700 characters.'; return;
      }
      update({prayer:area.value.trim(), prayerSource:'Your own words'});
      edit.focus();
    });
    const cancel = action('Cancel', () => {update({}); edit.focus();});
    const buttons = el('div','between');
    buttons.append(done,cancel);
    const writing = el('div','writing');
    writing.append(area);
    root.replaceChildren(writing,buttons,status);
    status.textContent = 'Changes stay on this screen.';
    area.focus();
  });
  const cancel = action('Cancel', () => {
    if (active) active.abort();
    reset();
  });
  function reset() {
    active = undefined;
    update({});
    savedFocus?.focus();
  }
  function update(changes, message='') {
    Object.assign(media, changes);
    if (disposed) return;
    prayer.textContent = media.prayer;
    label.textContent = media.prayerSource === 'Your own words' ? media.prayerSource :
      [media.prayerSource,media.prayerPattern].filter(Boolean).join(' · ');
    const context = prayerContext(media);
    if (context.circumstance) clearTopic.textContent = 'Leave out ' + context.circumstance;
    actions.replaceChildren(renew,edit);
    if (availability) {
      actions.append(modelButton);
      modelButton.hidden = false;
      modelButton.textContent = availability === 'available' ? 'Draft with AI' :
        availability === 'downloading' ? 'Check download' : 'Download on-device AI';
    }
    if (context.circumstance) actions.append(clearTopic);
    status.textContent = message || (availability === 'downloadable' ?
      'Optional browser model. This can take several GB. Use Wi-Fi.' : '');
    root.replaceChildren(prayer,label,actions,status);
  }
  async function run() {
    if (active || disposed || !availability) return;
    savedFocus = modelButton;
    const controller = active = new AbortController();
    const {signal} = controller;
    actions.replaceChildren(cancel);
    cancel.focus();
    status.textContent = availability === 'available' ? 'Writing on this device…' : 'Preparing the browser model…';
    const timeout = setTimeout(() => controller.abort(),availability === 'available' ? 45000 : 600000);
    try {
      const result = await generatePrayer(media,{model,signal,progress(percent){
        if (!disposed && active === controller) status.textContent = percent < 100 ?
          'Downloading the model · ' + percent + '%' : 'Writing on this device…';
      }});
      if (disposed || active !== controller) return;
      availability = 'available';
      active = undefined;
      update(result || {},result ? '' : 'This draft did not pass the checks. Your prayer is unchanged.');
      modelButton.focus();
    } catch {
      if (disposed || active !== controller) return;
      active = undefined;
      update({},'On-device AI is unavailable right now. Your prayer is unchanged.');
      modelButton.focus();
    } finally {clearTimeout(timeout);}
  }
  update({});
  if (model && typeof model.availability === 'function' && typeof model.create === 'function') {
    Promise.resolve().then(() => model.availability(options)).then(state => {
      if (disposed || !['available','downloadable','downloading'].includes(state)) return;
      availability = state;
      if (root.contains(actions) && !active) {
        const focused = actions.contains(doc.activeElement) ? doc.activeElement : null;
        update({});
        focused?.focus();
      }
    }).catch(() => {});
  }
  return () => {
    disposed = true;
    stopSongs();
    active?.abort();
    root.replaceChildren();
  };
}
