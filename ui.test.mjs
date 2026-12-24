import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('./Promises.html', import.meta.url), 'utf8');
const origin = 'https://promises.test';
const transcript = 'I feel grateful for the kindness of my friend Alexa';
const config = origin + '/api/config';

function expose(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
}

// Exercise the real capture/stop/decode/transcribe flow without audio hardware,
// remote models or a real account. Keep the same capability checks for guests.
function mockSpeech(t, window) {
  const mic = { opened: 0, stopped: 0, transcribed: 0 };
  const track = { stop() { mic.stopped++; }, addEventListener() {} };
  window.navigator.mediaDevices = {
    async getUserMedia() {
      mic.opened++;
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    }
  };
  expose(t, 'isSecureContext', true);
  expose(t, 'AudioContext', class {
    async resume() {}
    async close() {}
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { disconnect() {}, getFloatTimeDomainData() {} }; }
  });
  expose(t, 'MediaRecorder', class {
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['audio']) });
        this.onstop?.();
      });
    }
  });
  expose(t, 'OfflineAudioContext', class {
    async decodeAudioData() {
      return { numberOfChannels: 1, length: 16000, getChannelData: () => new Float32Array(16000).fill(0.2) };
    }
  });
  expose(t, 'Worker', class {
    constructor(url) {
      // Simulate an offline device for the optional embedding model.
      if (!String(url).endsWith('/speech-worker.mjs')) throw new Error('No cached model');
    }
    postMessage(audio) {
      assert.ok(audio instanceof Float32Array);
      mic.transcribed++;
      queueMicrotask(() => this.onmessage({ data: { type: 'done', text: transcript } }));
    }
    terminate() {}
  });
  return mic;
}

async function openApp(t, { adFree = false, modern = false, failSave = false, url = origin + '/Promises.html', firstVisit = false, enter = true, waitForMember } = {}) {
  // jsdom does not load external resources or execute embedded scripts by default.
  const { window } = new JSDOM(html, { url, pretendToBeVisual: true });
  const { document } = window;
  if(!firstVisit)window.localStorage.setItem('promises.intro','1');
  window.scrollTo = () => {};
  t.after(() => {
    window.dispatchEvent(new window.Event('pagehide'));
    window.close();
  });
  for (const key of ['window', 'document', 'navigator', 'location', 'history', 'localStorage',
    'sessionStorage', 'addEventListener', 'removeEventListener', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    const value = window[key];
    expose(t, key, typeof value === 'function' ? value.bind(window) : value);
  }
  const mic = mockSpeech(t, window);
  if (adFree) {
    window.Clerk = {
      user: { id: 'user_test', firstName: 'Ruth' },
      session: { id: 'session_test', getToken: async () => 'test-token' },
      async load() {},
      addListener() { return () => {}; },
    };
    t.mock.method(document.head, 'appendChild', script => { queueMicrotask(() => script.onload()); return script; });
  }
  const requests = [];
  window.fetch = async (input, options = {}) => {
    const url = new URL(input, origin).href;
    requests.push({ url, method: options.method ?? 'GET', body: options.body, headers: options.headers });
    if (url === config) {
      const key = adFree ? 'pk_test_' + btoa('example.clerk.accounts.dev$') : null;
      return Response.json({ clerkPublishableKey: key });
    }
    if (adFree && url === origin + '/api/me') {
      if(waitForMember)await waitForMember;
      return Response.json({ adFree, sync: true, history: [], profile: {}, ...(modern?{journalLimit:2000}:{}) });
    }
    if (modern && url === origin + '/api/operations') return Response.json({version:'test',consent:{version:'test'}});
    if (modern && url === origin + '/api/entries' && failSave) {
      failSave = false;
      return Response.json({},{status:503});
    }
    if (adFree && url === origin + '/api/entries' && options.method === 'POST') return Response.json(JSON.parse(options.body));
    return Response.json({}, { status: 404 });
  };
  expose(t, 'fetch', window.fetch);

  const app = document.querySelector('#app');
  const action = name => '[data-act="' + name + '"]';
  async function find(selector) {
    const deadline = Date.now() + 2500;
    while (!app.querySelector(selector) && Date.now() < deadline) await wait(10);
    const node = app.querySelector(selector);
    assert.ok(node, 'Missing ' + selector + ' on ' + app.textContent.replace(/\s+/g, ' ').slice(0, 300));
    return node;
  }
  async function click(name, value) {
    const node = await find(action(name) + (value ? '[data-value="' + value + '"]' : ''));
    assert.ok(!node.disabled, name + ' is disabled');
    node.click();
    await wait(0);
  }
  async function type(text) {
    const input = await find('textarea#words');
    input.value = text;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  const urls = () => requests.map(r => r.url);
  function privateDataCheck() {
    const observed = JSON.stringify([requests, window.localStorage, window.sessionStorage, window.location.href]);
    assert.doesNotMatch(observed, /Alexa|private123/i);
  }
  await import('./app.mjs?test=' + encodeURIComponent(t.name));
  await wait(0);
  if(enter)await click('check');
  return { app, mic, find, click, type, urls, requests, privateDataCheck };
}

test('guest confirms a suggestion before provider lookup, saves and revisits the offline promise', async t => {
  const { app, click, type, find, urls, requests, privateDataCheck } = await openApp(t);
  await click('type');
  await type('   ');
  assert.equal(app.querySelector('[data-act="suggest"]').disabled, true);
  await type('I am worried about my appointment tomorrow, private123');
  await click('suggest');
  await find('[data-act="pick"]');
  assert.equal(app.querySelectorAll('[data-act="pick"]').length, 4);
  assert.equal(app.querySelector('[data-act="show"]').disabled, true);
  const fourth = app.querySelectorAll('[data-act="pick"]')[3];
  await click('pick', fourth.dataset.value);
  assert.equal(fourth.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(urls(), [config]);
  await click('pick', 'worried');
  assert.deepEqual(urls(), [config]);
  assert.doesNotMatch(app.textContent, /Psalm 46:1/);
  privateDataCheck();
  await click('show');
  await find('[data-act="save"]');
  assert.deepEqual(urls(), [config, origin + '/api/media?id=worried']);
  assert.ok(requests.every(r => r.method === 'GET' && r.body == null));
  assert.match(app.textContent, /Psalm 46:1/);
  assert.match(app.textContent, /God is our refuge and strength/);
  assert.ok(app.querySelector('a[href="https://www.bible.com/bible/206/PSA.46"]'));
  assert.ok(app.querySelector('a[href="https://open.spotify.com/track/524KQvc46Y1X6HRomMKoBJ"]'));
  await click('save');
  await click('journey');
  assert.match(app.textContent, /Psalm 46:1/);
  await click('read');
  assert.equal(app.dataset.screen, 'reading');
  assert.match(app.textContent, /Psalm 46:1/);
  privateDataCheck();
});

test('a person can reject suggestions and choose a different feeling without sending their words', async t => {
  const { app, click, type, urls, privateDataCheck } = await openApp(t);
  await click('type');
  await type('I feel sad and alone, private123');
  await click('suggest');
  await click('all');
  assert.equal(app.querySelectorAll('[data-act="pick"]').length, 12);
  await click('pick', 'grateful');
  assert.deepEqual(urls(), [config]);
  await click('show');
  assert.deepEqual(urls(), [config, origin + '/api/media?id=grateful']);
  assert.match(app.textContent, /Psalm 107:1/);
  privateDataCheck();
});

test('guest voice gate never requests the microphone and keeps typing available', async t => {
  const { app, mic, click, urls } = await openApp(t);
  await click('voice');
  assert.equal(app.dataset.screen, 'gate');
  assert.equal(app.querySelector('[data-act="record"]'), null);
  assert.equal(mic.opened, 0);
  await click('type');
  assert.ok(app.querySelector('textarea#words'));
  assert.deepEqual(urls(), [config]);
});

test('private support screen skips feeling cards, media lookup and saving', async t => {
  const { app, click, type, urls, privateDataCheck } = await openApp(t);
  await click('type');
  await type('I may hurt myself tonight, private123');
  await click('suggest');
  assert.equal(app.dataset.screen, 'support');
  assert.doesNotMatch(app.textContent, /private123/);
  assert.equal(app.querySelector('[data-act="pick"], [data-act="save"], a[href*="spotify.com"]'), null);
  assert.deepEqual(urls(), [config]);
  privateDataCheck();
});

test('ad-free voice starts on request, releases the mic and lets the user correct the transcript before matching', async t => {
  const { app, mic, click, type, find, urls, requests, privateDataCheck } = await openApp(t, { adFree: true });
  await click('voice');
  assert.equal(app.dataset.screen, 'voice');
  assert.equal(mic.opened, 0);
  await click('record');
  assert.equal(mic.opened, 1);
  await click('stop');
  const words = await find('textarea#words');
  assert.equal(app.dataset.screen, 'type');
  assert.deepEqual(mic, { opened: 1, stopped: 1, transcribed: 1 });
  assert.equal(words.value, transcript);
  await type('I feel exhausted after lunch with Alexa');
  await click('suggest');
  const first = await find('[data-act="pick"]');
  assert.equal(first.dataset.value, 'tired');
  assert.equal(app.querySelectorAll('[data-act="pick"]').length, 4);
  assert.deepEqual(urls(), [config, origin + '/api/me']);
  await click('pick', 'tired');
  await click('show');
  assert.deepEqual(urls(), [config, origin + '/api/me', origin + '/api/media?id=tired']);
  await click('save');
  assert.equal(app.dataset.screen, 'journey');
  const entry = requests.at(-1);
  assert.equal(entry.url, origin + '/api/entries');
  assert.equal(entry.method, 'POST');
  assert.equal(entry.headers.Authorization, 'Bearer test-token');
  const saved = JSON.parse(entry.body);
  assert.match(saved.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(saved, { day: saved.day, moodId: 'tired', ref: 'Matthew 11:28' });
  privateDataCheck();
});

test('edits survive check-in Back, guest save and reopening a reading without sharing typed words', async t => {
  const {app,click,type,find,privateDataCheck} = await openApp(t);
  await click('type');
  await type('I am worried, private123');
  await click('suggest');
  await click('all');
  const own=await find('#own-feeling');
  own.value='Homesick <style>';
  own.dispatchEvent(new window.Event('input',{bubbles:true}));
  await click('pick','tired');
  await click('pick','worried');
  await click('show');
  assert.match(app.textContent,/Homesick <style> · Worried · Tired/);
  assert.equal(app.querySelector('style'),null);
  const prayerButton=label=>[...app.querySelectorAll('#prayer button')].find(button=>button.textContent===label).click();
  prayerButton('Edit');
  const prayer=await find('#prayer textarea');
  prayer.value='Lord, help me find my way. Amen.';
  prayerButton('Use my words');
  await click('backToCheck');
  assert.equal((await find('#own-feeling')).value,'Homesick <style>');
  assert.equal(app.querySelectorAll('[data-act="pick"][aria-pressed="true"]').length,2);
  await click('show');
  assert.match(app.textContent,/help me find my way/);
  await click('save');
  await click('read');
  assert.match(app.textContent,/help me find my way/);
  assert.equal(app.querySelector('[data-act="save"]'),null);
  prayerButton('Edit');
  (await find('#prayer textarea')).value='Lord, give me strength. Amen.';
  prayerButton('Use my words');
  await click('save');
  await click('read');
  assert.match(app.textContent,/give me strength/);
  privateDataCheck();
});

test('going back from a reading restores the exact suggestions and original words',async t=>{
  const {app,click,type,find,privateDataCheck}=await openApp(t);
  const words='I am worried and tired, private123';
  await click('type');await type(words);await click('suggest');
  const ids=()=>[...app.querySelectorAll('[data-act="pick"]')].map(el=>el.dataset.value);
  const original=ids();
  await click('pick',original[0]);await click('show');await click('backToCheck');
  assert.deepEqual(ids(),original);
  assert.equal((await find('[data-act="pick"]')).getAttribute('aria-pressed'),'true');
  await click('type');
  assert.equal((await find('#words')).value,words);
  privateDataCheck();
});


test('signed-in web saves the chosen prayer, never a transcript, and retains a failed reflection for retry',async t=>{
  const {app,click,type,find,requests,privateDataCheck}=await openApp(t,{adFree:true,modern:true,failSave:true});
  await click('type');await type('I am worried about tomorrow, private123');await click('suggest');
  await click('all');await click('pick','worried');await click('pick','tired');await click('show');
  const prayerButton=label=>[...app.querySelectorAll('#prayer button')].find(button=>button.textContent===label).click();
  prayerButton('Edit');
  const editor=await find('#prayer textarea');
  editor.value='Lord, give me rest. Amen.';
  await click('save');
  assert.equal(app.dataset.screen,'reading');
  assert.ok(!requests.some(row=>row.url.endsWith('/entries')));
  prayerButton('Use my words');
  await click('reflect');
  const note=await find('#reflection');
  note.value='My separate note';
  note.dispatchEvent(new window.Event('input',{bubbles:true}));
  await click('save');
  assert.equal(note.readOnly,false);
  assert.match(app.querySelector('[data-save-error][role=alert]').textContent,/still here/);
  assert.equal((await find('#reflection')).value,'My separate note');
  await click('save');
  const writes=requests.filter(row=>row.url.endsWith('/entries'));
  assert.equal(writes.length,2);
  assert.equal(writes[0].body,writes[1].body);
  const row=JSON.parse(writes[0].body);
  assert.equal(row.reflection,'My separate note');
  assert.deepEqual(row.context,{moodIds:['tired','worried'],ownFeeling:'',translation:'KJV',prayer:'Lord, give me rest. Amen.',source:'Your own words'});
  assert.match(app.textContent,/Tired · Worried/);
  await click('read');assert.match(app.textContent,/Lord, give me rest/);
  privateDataCheck();
});

test('discarding a draft clears it before returning to manual choices',async t=>{
  const {click,type,find,privateDataCheck}=await openApp(t);
  await click('type');await type('I am grateful, private123');await click('discardWords');await click('type');
  assert.equal((await find('#words')).value,'');privateDataCheck();
});

test('member browser Back and Forward retain the reading and guard a dirty reflection without storing private fields',async t=>{
  const {app,click,find}=await openApp(t);
  const traverse=async direction=>{
    const done=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));
    history.go(direction);await done;await wait(12);
  };
  await click('manual','worried');await click('show');await find('[data-act=reflect]');
  await traverse(-1);
  assert.equal(app.dataset.screen,'check');
  assert.equal(app.querySelector('[data-value=worried]').getAttribute('aria-pressed'),'true');
  await traverse(1);
  assert.match(app.textContent,/Psalm 46:1/);
  await click('reflect');
  const note=await find('#reflection');note.value='Test reflection to protect';
  note.dispatchEvent(new window.Event('input',{bubbles:true}));
  window.confirm=()=>false;
  await traverse(-1);
  assert.equal(app.dataset.screen,'reflect');assert.equal(note.value,'Test reflection to protect');
  assert.deepEqual(Object.keys(history.state),['promises']);
  assert.equal(typeof history.state.promises,'number');
  window.confirm=()=>true;await traverse(-1);
  assert.equal(app.dataset.screen,'reading');
});

test('browser Forward can skip from Journey directly to a saved reflection',async t=>{
  const {app,click,find}=await openApp(t,{adFree:true,modern:true});
  const saved='A quiet moment to keep.';
  await click('manual','worried');
  await click('show');
  await click('reflect');
  const note=await find('#reflection');
  note.value=saved;
  note.dispatchEvent(new window.Event('input',{bubbles:true}));
  await click('save');
  assert.equal(app.dataset.screen,'journey');
  await click('read');
  await click('reflect');
  const reflectionState=history.state;
  const count=history.length;
  const traverse=async direction=>{
    const done=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));
    history.go(direction);
    await done;
  };
  await traverse(-2);
  await find('[data-act="read"]');
  assert.equal(app.dataset.screen,'journey');
  await traverse(2);
  assert.equal((await find('#reflection')).value,saved);
  assert.equal(app.dataset.screen,'reflect');
  assert.equal(history.length,count);
  assert.deepEqual(history.state,reflectionState);
  assert.deepEqual(Object.keys(history.state),['promises']);
  assert.doesNotMatch(JSON.stringify([history.state,localStorage,sessionStorage,location.href]),/A quiet moment/);
});

test('a fresh browser opens the requested check-in directly',async t=>{
  const {app}=await openApp(t,{url:'https://app.mypromises.xyz/#check-in',firstVisit:true,enter:false});
  assert.equal(app.dataset.screen,'check');
  assert.equal(location.hash,'');
  assert.equal(app.querySelector('[data-intro]'),null);
  assert.equal(document.activeElement.tagName,'H1');
  app.querySelector('.bar button').click();
  assert.equal(app.dataset.screen,'today');
});

test('typing instead of a voice check-in returns to the originating screen',async t=>{
  const {app,click}=await openApp(t,{enter:false});
  await click('voice');
  assert.equal(app.dataset.screen,'gate');
  const voiceHistory=history.state.promises;
  await click('type');
  assert.equal(app.dataset.screen,'type');
  assert.equal(history.state.promises,voiceHistory);
  const back=()=>app.querySelector('button[aria-label=Back]').click();
  back();
  assert.equal(app.dataset.screen,'today');
  await wait(25);
  await click('check');
  await click('voice');
  await click('type');
  back();
  assert.equal(app.dataset.screen,'check');
  await wait(25);
});

test('returning members bypass onboarding on a direct link and settings retain their screen after saving',async t=>{
  const {app,click}=await openApp(t,{url:'https://app.mypromises.xyz/#check-in',enter:false});
  assert.equal(app.dataset.screen,'check');
  await click('today');await click('you');
  app.querySelector('#name').value='Guest';await click('prefs');
  assert.equal(app.dataset.screen,'you');assert.equal(app.querySelector('#name').value,'Guest');
});

test('a returning browser keeps the section chosen while account data loads',async t=>{
  let accountLoaded;
  const waitForMember=new Promise(resolve=>{accountLoaded=resolve;});
  const {app,click,find}=await openApp(t,{adFree:true,enter:false,waitForMember});
  await click('you');
  assert.equal(app.dataset.screen,'you');
  assert.match(app.textContent,/Loading account/);
  accountLoaded();
  await wait(0);
  assert.equal(app.dataset.screen,'you');
  await find('[data-act=account]');
  assert.equal(app.querySelector('nav [aria-current=page]').textContent,'You');
});

test('Console root opens hosting, with independent routing for a personal app link',async t=>{
  const {app}=await openApp(t,{url:'https://console.mypromises.xyz/',enter:false});
  assert.equal(app.dataset.screen,'live');
  assert.ok(app.querySelector('#live-join'));
});

test('a personal app path on a Console origin remains a member view',async t=>{
  const {app}=await openApp(t,{url:'https://console.mypromises.xyz/Promises.html',enter:false});
  assert.equal(app.dataset.screen,'today');
  assert.ok(app.querySelector('nav [aria-current=page]'));
});

test('public and member hosts use the landing page while workspace hosts retain their own apps',()=>{
  const config=JSON.parse(readFileSync(new URL('./vercel.json',import.meta.url),'utf8'));
  const routes=config.rewrites;
  for(const [host,shell] of [['app','Website'],['www','Website'],['console','Console'],['cockpit','Cockpit'],['live','Invite']]){
    const root=routes.find(rule=>rule.source==='/'&&rule.has?.some(c=>c.type==='host'&&c.value===host+'.mypromises.xyz'));
    assert.equal(root?.destination,'/'+shell+'.html');
  }
  assert.ok(!routes.some(route=>route.destination==='/Promises.html'));
  assert.equal(config.redirects.find(x=>x.source==='/Promises.html').destination,'https://mypromises.xyz/');
  const publishing=readFileSync(new URL('./scripts/publish-site.mjs',import.meta.url),'utf8');
  assert.ok(publishing.includes("join(root,'site','out')"));
  assert.ok(!publishing.includes('web/assets.mjs'));
});

test('You protects a changed profile, previews display choices and saves only presentation choices on this device',async t=>{
  const {app,click,find}=await openApp(t,{enter:false});
  await click('you');
  const name=await find('#name');
  name.value='A private name';
  for(const key of ['large','contrast','still']){
    const option=await find('[data-display='+key+']');option.click();
    assert.ok(document.documentElement.classList.contains('read-'+key));
  }
  window.confirm=()=>false;
  await click('today');
  assert.equal(app.dataset.screen,'you');assert.equal(name.value,'A private name');
  await click('prefs');
  assert.deepEqual(JSON.parse(localStorage.getItem('promises.display')),{large:true,contrast:true,still:true});
  assert.doesNotMatch(JSON.stringify(localStorage),/private name/);
  await click('resetDisplay');
  assert.ok(!document.documentElement.classList.contains('read-large'));
  window.confirm=()=>true;
  await click('journey');
  assert.ok(document.documentElement.classList.contains('read-large'));
  await click('you');await click('resetDisplay');await click('prefs');
  assert.deepEqual(JSON.parse(localStorage.getItem('promises.display')),{large:false,contrast:false,still:false});
});

test('guest copy is private by default, requires confirmation and contains the kept note without the input',async t=>{
  const {app,click,type,find}=await openApp(t);
  await click('type');await type('I am worried, private123');await click('suggest');await click('pick','worried');
  await click('show');await click('reflect');
  const note=await find('#reflection');note.value='Only this reflection';
  note.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.match(app.textContent,/Only for this session/);await click('save');await click('you');
  let payload,downloads=0;
  t.mock.method(URL,'createObjectURL',blob=>{payload=blob;return 'blob:local';});
  t.mock.method(window.HTMLAnchorElement.prototype,'click',()=>{downloads++;});
  window.confirm=()=>false;
  await click('guestExport');assert.equal(downloads,0);
  const original=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>original(fn,ms===30000?0:ms,...args));
  window.confirm=()=>true;
  await click('guestExport');assert.equal(downloads,1);
  const text=await payload.text();assert.match(text,/Only this reflection/);assert.doesNotMatch(text,/private123/);
});

test('a quick navigation after explicit Back never creates a duplicate browser stop',async t=>{
  const {app,click,find}=await openApp(t);
  await click('manual','worried');await click('show');await find('[data-act=reflect]');
  const start=history.state.promises;
  app.querySelector('[data-act=backToCheck]').click();
  app.querySelector('[data-act=all]').click();
  await wait(80);assert.equal(app.dataset.screen,'all');
  assert.ok(history.state.promises>start);
  async function back(){
    const done=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));
    history.back();await done;
  }
  await back();assert.equal(app.dataset.screen,'check');
  window.confirm=()=>true;
  await back();assert.equal(app.dataset.screen,'today');
});

test('a fresh browser opens Today and can save and reopen a guest entry without storage',async t=>{
  const {app,click,find}=await openApp(t,{firstVisit:true,enter:false});
  t.mock.method(window.Storage.prototype,'setItem',()=>{throw new Error('Not available');});
  assert.equal(app.dataset.screen,'today');
  assert.equal(app.querySelector('[data-intro]'),null);
  await click('check');await click('manual','grateful');await click('show');await find('[data-act=save]');
  await click('save');await click('read');assert.match(app.textContent,/Psalm 107:1/);
});

test('explicit welcome links show a static page with direct check-in, Today and account choices',async t=>{
  const {app,click}=await openApp(t,{url:origin+'/Promises.html#welcome',firstVisit:true,enter:false});
  assert.equal(app.dataset.screen,'welcome');
  assert.equal(app.querySelector('[data-intro]'),null);
  assert.ok(app.querySelector('[data-act=check]'));
  assert.ok(app.querySelector('[data-act=you]'));
  await click('today');
  assert.equal(app.querySelector('nav [aria-current=page]').textContent,'Today');
});

test('white reading, Today and Live text retain contrast even over the brightest artwork',()=>{
  const css=readFileSync(new URL('./promises.css',import.meta.url),'utf8');
  const luminance=rgb=>rgb.reduce((sum,value,i)=>sum+[.2126,.7152,.0722][i]*
    (value<=.04045?value/12.92:((value+.055)/1.055)**2.4),0);
  for(const selector of ['#app .hero .art::after','.reading .art::after,.preview .art::after','#app[data-screen=live-display]>.art::after','.dark>.art::after']){
    const declaration=css.split(selector+'{').at(-1).split('}')[0];
    assert.ok(!declaration.includes('transparent'));
    const stops=declaration.match(/#[a-f0-9]{8}/ig);
    assert.ok(stops?.length);
    for(const stop of stops){
      const [r,g,b,a]=stop.slice(1).match(/../g).map(value=>Number.parseInt(value,16)/255);
      const brightest=[r,g,b].map(c=>c*a+1-a);
      assert.ok(1.05/(luminance(brightest)+.05)>=4.5,selector+' '+stop);
    }
  }
});
