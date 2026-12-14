import assert from 'node:assert/strict';
import test from 'node:test';
import { fallback, suggest } from './engine.mjs';
import { moods } from './catalogue.mjs';

const ids = result => result.options.map(mood => mood.id);

test('catalogue has a consistent reference, chapter, prayer and worship choice per mood', () => {
  assert.equal(new Set(moods.map(m => m.id)).size, 12);
  for (const mood of moods) {
    for (const key of ['label', 'id', 'hint', 'verse', 'ref', 'chapter', 'prayer', 'artist', 'song']) {
      assert.ok(mood[key]?.trim(), mood.id + ' needs ' + key);
    }
    assert.equal(mood.ref.match(/ (\d+):/)[1], mood.chapter.split('.')[1]);
  }
  assert.equal(moods.find(m => m.id === 'worried').ref, 'Psalm 46:1');
});

test('explicit emotions, not substrings, take precedence over suggestions', () => {
  for (const [input, expected] of Object.entries({
    unhappy: 'sad', 'not at all happy': 'sad', 'burned out': 'tired', burnout: 'tired',
    grief: 'sad', broke: 'financial', 'I lost my job': 'financial', 'I lost my mum': 'sad', 'It broke my heart': 'sad',
    'I am exhausted': 'tired', 'I feel lost today': 'lost', 'I feel lonely.': 'lonely',
    'I’m NOT angry, I’m worried!': 'worried', 'I feel hopeful': 'hopeful', 'overwhelmed': 'overwhelmed',
  })) {
    const picks = ids(fallback(input));
    assert.equal(picks[0], expected, input);
    assert.equal(new Set(picks).size, 3);
  }
  assert.ok(!ids(fallback('I am not happy')).includes('hopeful'));
  assert.ok(!ids(fallback('I’m no longer worried, I am calm')).includes('worried'));
  assert.ok(!ids(fallback('ungrateful')).includes('grateful'));
  assert.deepEqual(ids(fallback(' ')), []);
});

test('distinguishes the feeling someone reports from what they pray for', async () => {
  const text = 'I feel worried about tomorrow and I need a little peace today.';
  const result = await suggest(text, {
    // Even a model that strongly matches "peace" should respect the request.
    embed: async batch => batch.map((_, i) => i === 0 || i === 3 ? [1, 0] : [0, 1]),
  });
  for (const choices of [result, fallback(text), fallback('I am worried, praying for God’s peace.')]) {
    assert.equal(ids(choices)[0], 'worried');
    assert.ok(!ids(choices).includes('peaceful'));
  }
  assert.equal(ids(fallback('I need a little hope, but I feel alone.'))[0], 'lonely');
  assert.equal(ids(fallback('I was praying for peace and now I feel calm.'))[0], 'peaceful');
  assert.equal(ids(fallback('I feel peaceful and want more peace.'))[0], 'peaceful');
});

test('ranked choices combine signals without sharing scripture, track data or raw input in results', async () => {
  const input = 'a hazy afternoon';
  const progress = [];
  const result = await suggest(input, {
    onProgress: n => progress.push(n),
    embed: async batch => {
      assert.equal(batch[0], input);
      assert.equal(batch.length, 25);
      for (const mood of moods) {
        assert.ok(!batch.includes(mood.verse));
        assert.ok(!batch.includes(mood.artist));
      }
      return batch.map((_, i) => i === 0 || i === 9 ? [1, 0] : [0, 1]);
    },
  });
  assert.equal(result.source, 'model');
  assert.equal(ids(result)[0], 'financial');
  assert.deepEqual(progress, [0, 100]);
  for (const option of result.options) assert.deepEqual(Object.keys(option).sort(), ['hint','id','label']);
  assert.ok(!JSON.stringify(result).includes(input));
});

test('a contradictory semantic match cannot flip unhappy to happy', async () => {
  const result = await suggest('unhappy', {
    embed: async batch => batch.map((_, i) => i === 0 || i === 11 ? [1, 0] : [0, 1]),
  });
  assert.equal(ids(result)[0], 'sad');
});

test('failure and malformed embeddings use local suggestions', async () => {
  for (const embed of [async () => { throw Error('offline'); }, async () => [[]]]) {
    assert.deepEqual(await suggest('worried', { embed }), fallback('worried'));
  }
});

test('private support route precedes retrieval', async () => {
  let called = false;
  for (const input of ['I may hurt myself', 'I do not want to live', 'I’m not safe', 'I am suicidal', 'I don’t want to wake up tomorrow', 'I’m tired of living']) {
    const response = await suggest(input, {embed: async () => { called = true; }});
    assert.deepEqual(response, { source: 'support', options: [] });
  }
  assert.equal(called, false);
});

test('a cancelled result is never displayed', async () => {
  const controller = new AbortController();
  const request = suggest('sad', { signal: controller.signal, embed: async () => [] });
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
});

test('superseded worker terminates and download timeout uses local results', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const original = globalThis.Worker;
  let stopped = 0;
  t.after(() => { if (original) globalThis.Worker = original; else delete globalThis.Worker; });
  globalThis.Worker = class {
    constructor(path) { assert.equal(path, new URL('./engine.mjs', import.meta.url).href); }
    postMessage() {}
    terminate() { stopped++; }
  };
  const first = suggest('tired');
  const second = suggest('peaceful');
  await assert.rejects(first, { name: 'AbortError' });
  t.mock.timers.tick(18001);
  assert.deepEqual(await second, fallback('peaceful'));
  assert.equal(stopped, 2);
});

test('only original situation descriptions are embedded for both pairings', async () => {
  const { readings, chooseReading } = await import('./pairings.mjs');
  assert.equal(readings.length,24);
  assert.equal(new Set(readings.map(x=>x.ref)).size,24);
  assert.equal(new Set(readings.map(x=>x.song)).size,24);
  const result=await suggest('I am worried and replaying a conversation', {
    embed:async batch=>{
      for(const item of readings){
        for(const key of ['verse','prayer','artist','song']) assert.ok(!batch.includes(item[key]));
      }
      return batch.map((_,i)=>i===0||i===13?[1,0]:[0,1]);
    }
  });
  assert.equal(result.preferences.worried,true);
  const first=chooseReading('worried');
  const history=[{moodId:'worried',ref:first.ref}];
  assert.equal(chooseReading('worried',history).ref,'Psalm 94:19');
  assert.equal(chooseReading('worried',history,false).ref,first.ref);
  assert.equal(chooseReading('worried',[],true).ref,'Psalm 94:19');
  assert.equal(chooseReading('worried',history,undefined,first.ref).ref,first.ref);
});
