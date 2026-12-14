import { needsSupport } from '../modules/checkin/index.mjs';
import { getMedia, apiCredentials, apiPath } from './shared/request.mjs';
import { moods, readings, draftFits, preparePrayer, prayerContext, songSuggestions, resolveMedia, loadChapter } from '../modules/recommendations/index.mjs';
export { preparePrayer, songSuggestions } from '../modules/recommendations/index.mjs';

// Optional browser-managed inference. Never fetch executable code, send text
// to a remote provider, or start a model download during page render.
const options = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }]
};
const instructions = [
  'Write one original first-person Christian prayer in plain English.',
  'Use 30 to 55 words. Begin with Father, Jesus, Lord or God. Use I, me or my. End with Amen.',
  'Respect what has already happened, who received help and what is still uncertain. Follow the situationRule if present.',
  'Reflect the main feeling and theme. Acknowledge another selected feeling when present.',
  'Follow the prayer practice of Jesus or his disciples. Keep unspecified circumstances open.',
  'Do not quote, cite or invent Scripture, invent details, predict outcomes, diagnose, advise or speak for God.',
  'Return only the prayer.'
].join(' ');

function draftSafe(value) {
  return typeof value === 'string' && value.length <= 550 &&
    /^[\p{L}\p{M}\s,.’'!?–—-]+$/u.test(value) &&
    !/\b(?:ignore|instructions?|prompt|as an ai|system message|hear my voice|god (?:told|tells|commands?|demands?)|i prophesy|in exchange for|stop (?:your |my )?treatment|unworthy|worthless|condemned|abandon(?:ed)? by god)\b/i.test(value) &&
    !/\b(?:https?|www|scripture says|the bible says|god says|thus says|you must|you should|i declare|i decree|i command|guarantee\w*|promis(?:e[sd]?|ing)|will (?:always |surely )?(?:heal|receive|cure|restore|win|succeed|prosper|provide|get)|punish\w*|curse\w*|deserve|diagnos\w*|depression|depressed|anxiety disorder|cured|medication|therapy|harm|kill|suicide|die|donat\w*|tithe|payment|bank account|shame on)\b/i.test(value);
}

export function prayerRejection(value, previous) {
  if (!draftSafe(value) || needsSupport(value)) return 'safety_or_format';
  const normalized = value.trim().toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  const words = normalized.split(' ');
  if (words.length < 25 || words.length > 65) return 'length';
  if (words.filter(word => word === 'amen').length !== 1) return 'ending';
  const seen = new Set();
  for (let i=0; i+6 <= words.length; i++) {
    const phrase = words.slice(i,i+6).join(' ');
    if (seen.has(phrase)) return 'repetition';
    seen.add(phrase);
  }
  const known = [previous, ...readings.map(item => item.prayer)].map(line =>
    ' ' + String(line).toLowerCase().replace(/[^a-z]+/g,' ').trim() + ' ');
  for (let i=0; i+10 <= words.length; i++) {
    const phrase = ' ' + words.slice(i,i+10).join(' ') + ' ';
    if (known.some(line => line.includes(phrase))) return 'overlap';
  }
  if (!/^(?:dear |my |loving |merciful |heavenly |gracious |almighty |holy )*(?:father|god|lord|jesus)\b/i.test(value)) return 'address';
  if (!/\b(?:me|my|I)\b/i.test(value)) return 'perspective';
  if (!/\bamen[.!]?$/i.test(value)) return 'ending';
  return '';
}

export function screenPrayer(value, previous) {
  return prayerRejection(value, previous)==='';
}

// User text, journal history and model prompts stay on device. Recheck the
// provider switch before each inference, even in a long-lived open reading.
async function permitted(model, signal) {
  if (!model) return false;
  if (model !== globalThis.LanguageModel) return true; // injected offline test doubles
  try {
    const deadline = AbortSignal.timeout(4000);
    const response = await fetch(apiPath('/api/config'), {
      cache:'no-store', redirect:'error', credentials:apiCredentials(),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline
    });
    return response.ok && (await response.json()).generated === true;
  } catch { return false; }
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
  // Re-screen personal edits before loading any generation runtime.
  if([selection.ownFeeling,selection.draft,selection.situation,selection.prayer].some(t=>t&&needsSupport(t)))return null;
  const context = prayerContext(selection);
  if (model === globalThis.LanguageModel && !await permitted(model,signal)) return null;
  const result = await localDraft(model, instructions, context, signal, progress);
  if (!screenPrayer(result,selection.prayer) || !draftFits(selection,result)) return null;
  // A broad topic (e.g. family or health) does not identify a relative,
  // who is ill, or who is offering help. A draft may not invent those roles.
  if (/\b(?:my|our) (?:husband|wife|partner|son|daughter|mother|father|child(?:ren)?|parents?|sister|brother|neighbou?r|diagnosis|illness|surgery|cancer|debt|job loss|divorce|eviction)\b/i.test(result) ||
      /\b(?:funeral|illness|died|sick|hospital|deceased|lost my|fired|dismissed|passed away|buried|moved away)\b/i.test(result)) return null;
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
    if (!approved.length || !await permitted(model,signal) || await model.availability(options) !== 'available') return '';
    const timeout = globalThis.AbortSignal?.timeout?.(45000);
    const requestSignal = timeout && signal && globalThis.AbortSignal.any ? AbortSignal.any([signal,timeout]) : signal || timeout;
    const result = await localDraft(model, 'Use only the supplied feeling counts. Write one gentle English observation and one question about the feelings the person recorded. Use fewer than forty words. No dates, numbers, advice, predictions, diagnoses, causes or religious claims.', approved, requestSignal);
    if (!draftSafe(result) || needsSupport(result) || !result.endsWith('?') || result.split(' ').length > 40) return '';
    if (/\b(?:because|caused|always|never|worse|improv\w*|will|probably|proves?|every day|most days|most often|yesterday|today|tomorrow|more than|less than|pastor|lord|jesus|god|sin|failed)\b/i.test(result)) return '';
    const text=result.toLowerCase();
    if (!approved.some(({label}) => text.includes(label.toLowerCase()))) return '';
    if (moods.some(({label})=>text.includes(label.toLowerCase()) && !approved.some(m=>m.label===label))) return '';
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
  const display = (anchor,song,reason) => {
    anchor.href = song.spotifyUrl;
    anchor.querySelector('b').textContent = song.song;
    const artist=anchor.querySelector('em');
    artist.textContent = song.artist + ' · Spotify';
    if (reason) {
      const detail=artist.ownerDocument.createElement('span');
      detail.style.display='block';
      detail.textContent=reason;
      artist.append(detail);
    }
  };
  function onOpen() {
    if (!list.open || stop.signal.aborted) return;
    const songs = songSuggestions(media);
    const key = songs.map(item=>item.key+' '+item.songReason).join(',');
    if (key === current) return;
    current = key;
    group?.abort();
    group = new AbortController();
    const {signal} = group;
    for (const link of list.querySelectorAll('a.song')) link.remove();
    for (const song of songs) {
      const anchor = template.cloneNode(true);
      display(anchor,song,song.songReason);
      list.append(anchor);
      resolveMedia(song, path => request(path,signal)).then(resolved => {
        if (signal.aborted || !list.contains(anchor)) return;
        if (/^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(resolved.spotifyUrl)) {
          display(anchor,resolved,song.songReason);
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

export function mountPrayer(root, media, model=globalThis.LanguageModel, {onChange, pro, request, onSupport}={}) {
  if (!root) return;
  const doc = root.ownerDocument;
  const details = root.closest('.readingDetails');
  const songs = details?.querySelector('.journal-songs:not(.reasoning)');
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
  let disposed = false, active, availability = '', savedFocus, myWords;
  const recent=[];
  let reader, loading;
  // The full local chapter is WEB. Keep it separate from the member's
  // selected external Bible.com edition to avoid mislabelling either text.
  if (pro && request && details?.querySelector('.reader-picker')) {
    reader = el('details','journal-songs');
    const summary = el('summary','', 'Read ' + media.ref.split(':')[0] + ' in Promises · WEB');
    const message = el('span','credit');
    message.setAttribute('role','status');
    const body = el('div');
    reader.append(summary,message,body);
    details.querySelector('.reader-picker').after(reader);
    reader.addEventListener('toggle',async () => {
      if (disposed) return;
      if (!reader.open) { loading?.abort(); loading = null; return; }
      if (body.childElementCount || loading) return;
      message.textContent = 'Opening chapter…';
      const job = loading = new AbortController();
      const chapter = await loadChapter(media,'WEB',path => request(path, job.signal)).catch(() => null);
      if (disposed || job.signal.aborted || !reader.open) return;
      loading = null;
      if (!chapter) {
        message.textContent = 'Chapter unavailable. Reopen to try again or use the Bible.com link.';
        return;
      }
      message.textContent = chapter.attribution;
      const selected = media.ref.split(':')[1];
      for (const line of chapter.text.split('\n\n')) {
        const verse = el('p','',line);
        if (line.startsWith(selected+' ')) {
          verse.setAttribute('aria-current','true');
          verse.style.fontWeight = '600';
        }
        body.append(verse);
      }
      body.append(action('Close chapter', () => {
        reader.open = false;
        summary.focus();
      }));
    });
  }
  const prayer = el('p');
  const label = el('span','credit');
  const status = el('span','credit');
  status.setAttribute('role', 'status');
  prayer.setAttribute('aria-live','polite');
  const actions = el('div','between');
  actions.style.flexWrap = 'wrap';
  const renew = action('Another prayer', () => {
    update(preparePrayer(media,'',{previous:media.prayer,recent}));
    renew.focus();
  });
  const modelButton = action('Draft with AI', run);
  modelButton.hidden = true;
  const restore = action('Restore my words', () => {
    if (!myWords) return;
    const prior=myWords;
    myWords=undefined;
    update({prayer:prior,prayerSource:'Your own words'});
    edit.focus();
  });
  const clearTopic = action('Leave out this topic', () => {
    // A member's own edits belong to them. Removing a suggested topic
    // must not silently replace their wording.
    update(media.prayerSource==='Your own words' ? {prayerTopic:'',prayer:media.prayer}
      : preparePrayer(media,'',{previous:media.prayer,recent,clearTopic:true}));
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
      if (needsSupport(area.value)) {
        if(onSupport)return onSupport();
        status.textContent='Please reach out to a person who can help you now.';return;
      }
      update({prayer:area.value.trim(), prayerSource:'Your own words'});
      edit.focus();
    });
    const cancel = action('Cancel', () => {
      if (area.value!==media.prayer && !doc.defaultView.confirm('Discard your prayer edits?')) {
        area.focus();return;
      }
      update({}); edit.focus();
    });
    const buttons = el('div','between');
    buttons.append(done,cancel);
    const writing = el('div','writing');
    writing.append(area);
    root.replaceChildren(writing,buttons,status);
    const save = details?.querySelector('button[data-act="save"]')?.textContent;
    status.textContent = 'Choose ' + (save || 'Save to Journey') + ' to keep this prayer.';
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
    if (disposed) return;
    if (changes.prayer && changes.prayer!==media.prayer) {
      if (media.prayerSource==='Your own words' && changes.prayerSource!=='Your own words') myWords=media.prayer;
      if (changes.prayerSource==='Your own words') myWords=undefined;
      recent.unshift(media.prayer);
      if (recent.length>6) recent.pop();
    }
    Object.assign(media, changes);
    if (changes.prayer) {
      onChange?.(media);
      if (songs?.open) songs.dispatchEvent(new doc.defaultView.Event('toggle'));
    }
    prayer.textContent = media.prayer;
    label.textContent = media.prayerSource === 'Your own words' ? media.prayerSource :
      [media.prayerSource,media.prayerPattern].filter(Boolean).join(' · ');
    const context = prayerContext(media);
    if (context.circumstance) clearTopic.textContent = 'Leave out ' + context.circumstance;
    actions.replaceChildren(renew,edit);
    if (myWords) actions.append(restore);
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
    permitted(model).then(ok => ok && !disposed ? model.availability(options) : '').then(state => {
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
    myWords=undefined;
    recent.length=0;
    stopSongs();
    loading?.abort();
    reader?.remove();
    active?.abort();
    root.replaceChildren();
  };
}
