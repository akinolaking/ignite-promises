import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { checkHeader, manifestFor, stage } from './training/prayer/manifest.mjs';
import { JSDOM } from 'jsdom';
import { chooseReading, loadChapter, prayerContext, preparePrayer, readings, readingReason,
  resolveMedia, songSuggestions } from './modules/recommendations/index.mjs';
import { generatePrayer, mountPrayer, recap, screenPrayer } from './web/prayer.mjs';
import { createMedia } from './server/modules/media/index.mjs';
import { Problem } from './server/shared/errors.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
const sample = chooseReading('worried');
const draft = 'Father, I bring my fears about work to you. Give me shelter in the quiet of your presence. As I wait, help me surrender the outcome to you. Amen.';

function endpoint({ subscriber = true, policy, providers } = {}) {
  const {routes} = createMedia(providers, {policy, authenticate:async (headers,billing) => {
    assert.equal(billing,false);
    if (headers.authorization !== 'signed') throw new Problem(401,'Sign in');
    return {userId:'user_Reader',adFree:subscriber};
  }});
  return async (path, authorization='signed') => {
    const out = {};
    await routes.media({method:'GET',params:new URL(path,'https://example.test').searchParams,headers:{authorization}}, {
      setHeader(key,value) {out[key] = value;},
      status(code) {out.status = code; return this;},
      json(data) {out.data = data;}
    });
    assert.equal(out['Cache-Control'],'private, no-store');
    return out;
  };
}

test('mixed feelings, optional topics, negation and saved references stay anchored to the confirmed choice', () => {
  const cases = {
    worried:'I feel grateful too', grateful:'I am struggling', peaceful:'There is change ahead',
    lost:'I need wisdom', tired:'I need a break', sad:'We attended a funeral',
    overwhelmed:'I need support', uncertain:'I cannot make sense of it',
    financial:'What can I give?', lonely:'I want to serve', hopeful:'I keep praying',
    angry:'We had an argument'
  };
  for (const [id,draft] of Object.entries(cases)) {
    const chosen = chooseReading(id,[],false,null,{draft});
    assert.equal(chosen.key,id+'-3',id);
    assert.equal(chooseReading(id,[],true,chosen.ref),chosen);
    assert.equal(chooseReading(id,[],false,null,{draft:'not '+draft}).key,id);
    assert.ok(readingReason(chosen).includes(chosen.ref));
  }
  const moodIds = ['worried','grateful','grateful','foreign details','sad'];
  const chosen = chooseReading('worried',[],false,null,{moodIds});
  assert.equal(chosen.ref,'Philippians 4:6');
  const prayer = preparePrayer(chosen,'This is not about my boss, it is about my thesis',{moodIds});
  assert.equal(prayer.prayerTopic,'study');
  assert.match(prayer.prayer,/gratitude and my sadness/);
  const prompt = prayerContext({...chosen,...prayer,moodIds});
  assert.deepEqual(prompt.additionalFeelings,['Grateful','Sad']);
  assert.doesNotMatch(JSON.stringify(prompt),/foreign details|boss|thesis/);
});

test('prayer edits rerank four related songs while lookups contain only public catalogue IDs', async () => {
  const songs = prayer => songSuggestions({...sample,prayer});
  const first = songs('I need guidance for my life.');
  const second = songs('I need comfort and peace.');
  assert.equal(second.length,4);
  assert.notDeepEqual(first,second);
  const calls = [];
  for (const row of second) await resolveMedia(row, path => calls.push(path));
  assert.deepEqual(calls,second.map(row=>'/api/media?id='+row.key));
  for (const item of readings) {
    const recommendations = songSuggestions(item);
    assert.equal(new Set([...recommendations,item].map(row=>row.song)).size,5);
  }
});

test('all 36 readings have a full, attributed WEB chapter without sending input to a provider',async t => {
  const outbound = t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected');});
  const get = endpoint();
  const chapters = new Set();
  for (const item of readings) {
    const chapter = await loadChapter(item,'WEB',async path => (await get(path)).data);
    assert.equal(chapter.ref,item.ref);
    assert.match(chapter.attribution,/World English Bible \(2006\)/);
    const verses = chapter.text.split('\n\n');
    const verse = Number(item.ref.split(':')[1]);
    assert.ok(verses.length > 1);
    assert.ok(verses[verse-1]?.startsWith(verse+' '));
    if (item.key.endsWith('-3')) assert.equal(verses[verse-1],verse+' '+item.verse);
    chapters.add(chapter.title);
  }
  assert.equal(chapters.size,33);
  assert.equal(outbound.mock.callCount(),0);
});

test('chapter reading requires a verified member, a fixed reading and a matching WEB response',async () => {
  const get = endpoint();
  const valid = '/api/media?id=worried&chapter=WEB';
  assert.equal((await get(valid,'other')).status,401);
  assert.equal((await endpoint({subscriber:false})(valid)).status,200);
  assert.equal((await endpoint({subscriber:false})(valid,'unsigned')).status,401);
  for (const invalid of [valid+'&adFree=true',valid+'&chapter=WEB',valid.replace('worried','other'),valid.replace('WEB','NIV')]) {
    assert.equal((await get(invalid)).status,400);
  }
  const current = (await get(valid)).data;
  assert.equal(await loadChapter(sample,'NIV',()=>current),null);
  assert.equal(await loadChapter(sample,'WEB',()=>({...current,ref:'invented'})),null);
  assert.equal(await loadChapter(sample,'WEB',()=>({...current,version:'NIV'})),null);
  assert.equal(await loadChapter(sample,'WEB',()=>{throw Error('unavailable');}),null);
});

test('provider stops are independent and fail closed on unavailable policy', async t => {
  t.mock.method(console,'info',()=>{});
  const calls=[];
  const providers = {
    track: async () => {calls.push('music');return null;},
    passage: async () => {calls.push('scripture');return null;}
  };
  for (const [policy,expected] of [
    [async()=>({music:true,scripture:false}),['music']],
    [async()=>({music:false,scripture:true}),['scripture']],
    [async()=>({}),[]],
    [async()=>{throw Error('unavailable');},[]]
  ]) {
    calls.length = 0;
    const response=await endpoint({providers,policy})('/api/media?id=worried');
    assert.equal(response.data.ref,sample.ref);
    assert.deepEqual(calls,expected);
  }
});

test('chapter opens on demand, editing notifies Journey, navigation cancels pending work', async t => {
  const {window} = new JSDOM('<section class="readingDetails"><div class="reader-picker"></div><details class="journal-songs reasoning"></details><div id="root"></div></section>');
  t.after(()=>window.close());
  const {document} = window, root = document.getElementById('root');
  const media = {...sample,...preparePrayer(sample)};
  let calls = 0, changed;
  const get = endpoint();
  const stop = mountPrayer(root,media,null,{pro:false,request:async path=>{
    calls++;
    return (await get(path)).data;
  },onChange:updated=>{changed = updated.prayer;}});
  const reader = document.querySelector('.reader-picker + details');
  assert.equal(calls,0);
  reader.open=true;
  reader.dispatchEvent(new window.Event('toggle'));
  await turn();
  assert.equal(reader.querySelectorAll('p').length,11);
  assert.ok(reader.querySelector('[aria-current=true]').textContent.includes('refuge'));
  assert.equal(calls,1);
  root.querySelector('button').click();
  assert.equal(changed,media.prayer);
  stop();
  assert.equal(reader.isConnected,false);
  let signal;
  const release = mountPrayer(root,media,null,{pro:true,request:(_,s)=>{
    signal=s;
    return new Promise(resolve=>s.addEventListener('abort',()=>resolve(null)));
  }});
  const next = document.querySelector('.reader-picker + details');
  next.open=true;
  next.dispatchEvent(new window.Event('toggle'));
  release();
  assert.equal(signal.aborted,true);
  assert.equal(next.isConnected,false);
});

test('inferred family roles, repeated sentences and copied ten-word spans are rejected', async () => {
  const model={create:async()=>({prompt:async()=>draft.replace('about work','about my daughter')})};
  assert.equal(await generatePrayer(sample,{model}),null);
  assert.equal(screenPrayer(draft,'A different beginning. '+draft.slice(8)),false);
  assert.equal(screenPrayer(draft.replace('Amen.', 'Give me shelter in the quiet of your presence. Amen.'),''),false);
  assert.equal(screenPrayer(draft.replace('about work','about what god told me'),''),false);
});

test('hosted generation and recaps check the provider switch before any prompt',async t=>{
  const old=globalThis.LanguageModel;
  t.after(()=>{if(old)globalThis.LanguageModel=old; else delete globalThis.LanguageModel;});
  let creates=0;
  globalThis.LanguageModel={availability:async()=>'available',create:async()=>{
    creates++;
    return {prompt:async()=>draft};
  }};
  let policy={generated:false};
  const network=t.mock.method(globalThis,'fetch',async (path,options)=>{
    assert.equal(path,'/api/config');
    assert.equal(options.cache,'no-store');
    if (!policy) throw Error('down');
    return Response.json(policy);
  });
  for (const state of [{generated:false},{},null]) {
    policy=state;
    assert.equal(await generatePrayer(sample),null);
    assert.equal(await recap({counts:{worried:1}}),'');
  }
  assert.equal(creates,0);
  policy={generated:true};
  assert.equal((await generatePrayer(sample)).prayer,draft);
  assert.equal(creates,1);
  assert.equal(network.mock.callCount(),7);
});

test('offline release staging rejects malformed metadata, wrong architectures and unapproved hashes', async () => {
  const integer = (n,size=4) => {const bytes=Buffer.alloc(size);bytes.writeUInt32LE(n);return bytes;};
  const str = s => [integer(s.length,8), Buffer.from(s)];
  function header(arch='qwen3',format=15) {
    const entries = [
      [...str('general.architecture'),integer(8),...str(arch)],
      [...str('tokenizer.ggml.tokens'),integer(9),integer(8),integer(2,8),...str('a'),...str('b')],
      ...Object.entries({'general.file_type':format,'qwen3.block_count':28,'qwen3.embedding_length':1024,
        'qwen3.feed_forward_length':3072,'qwen3.attention.head_count':16,'qwen3.attention.head_count_kv':8
      }).map(([key,n])=>[...str(key),integer(4),integer(n)])
    ];
    return Buffer.concat([Buffer.from('GGUF'),integer(3),integer(300,8),integer(entries.length,8),...entries.flat()]);
  }
  checkHeader(header());
  for (const bad of [header('wrong'),header('qwen3',12),Buffer.from('GGUF'),header().subarray(0,100)]) {
    assert.throws(()=>checkHeader(bad),/metadata/);
  }
  const hash = 'f'.repeat(64);
  const {manifest,pin} = manifestFor('1.2.3',390000000,hash,hash);
  assert.equal(pin.sha256,createHash('sha256').update(manifest).digest('hex'));
  assert.equal(pin.bytes,manifest.length);
  assert.equal(pin.modelBytes,390000000);
  assert.equal(pin.modelSha256,hash);
  assert.equal(pin.url,'https://models.mypromises.xyz/promises-prayer/1.2.3/manifest.json');
  assert.equal(JSON.parse(manifest).url,'https://models.mypromises.xyz/promises-prayer/1.2.3/'+hash+'.gguf');
  for (const [version,bytes,approved] of [['1.0',300000000,hash],['1.0.1',1,hash],
      ['01.2.3',300000000,hash],['1.0.0',300000000,'0'.repeat(64)]]) {
    assert.throws(()=>manifestFor(version,bytes,hash,approved));
  }
  await assert.rejects(stage(import.meta.filename,'1.0.0',hash,'manifest.json'),/size/);
});
