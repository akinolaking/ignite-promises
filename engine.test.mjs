import assert from 'node:assert/strict';
import test from 'node:test';
import { fallback, suggest } from './engine.mjs';
import { moods, readings, chooseReading } from './modules/recommendations/index.mjs';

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
    assert.equal(picks.length, 4);
    assert.equal(new Set(picks).size, 4);
  }
  assert.ok(!ids(fallback('I am not happy')).includes('hopeful'));
  assert.ok(!ids(fallback('I’m no longer worried, I am calm')).includes('worried'));
  assert.ok(!ids(fallback('ungrateful')).includes('grateful'));
  assert.deepEqual(ids(fallback(' ')), []);
});

test('both paths offer four distinct feelings and leave fewer when exclusions require it', async () => {
  const mixed = 'I am angry, overwhelmed, lonely and worried.';
  const excluded = 'I am not angry or anxious or grateful or lonely or hopeful or sad or tired or overwhelmed or peaceful or lost. I am unsure.';
  const embed = async batch => batch.map(() => [1, 0]);
  for (const result of [fallback(mixed), await suggest(mixed, { embed })]) {
    assert.deepEqual(ids(result).sort(), ['angry', 'lonely', 'overwhelmed', 'worried']);
  }
  for (const result of [fallback(excluded), await suggest(excluded, { embed })]) {
    assert.deepEqual(ids(result), ['uncertain', 'financial']);
  }
  assert.ok(!ids(fallback('happy')).includes('financial'));
  assert.ok(!ids(fallback('I am worried but not tired')).includes('tired'));
});

test('distinguishes the feeling someone reports from what they pray for', async () => {
  const text = 'I feel worried about tomorrow and I need a little peace today.';
  const result = await suggest(text, {
    // Even a model that strongly matches "peace" should respect the request.
    embed: async batch => batch.map((_, i) => i === 0 || i === 3 ? [1, 0] : [0, 1]),
  });
  for (const choices of [result, fallback(text), fallback('I am worried, praying for God’s peace.')]) {
    assert.equal(ids(choices).length, 4);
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

test('a loved one’s reported feelings stay separate from the speaker’s own check-in', async () => {
  for (const [text,expected,other] of [
    ['My husband is sad. I am grateful.','grateful',['sad']],
    ['I am tired but she is lonely and worried.','tired',['lonely','worried']],
    ['My parents are anxious but I feel peaceful.','peaceful',['worried']],
    ['My brother is worried. So am I. I feel worried.','worried',[]],
    ['My mother died and I am grieving.','sad',[]]
  ]) {
    for (const result of [fallback(text), await suggest(text,{embed:async batch=>batch.map(()=>[1,0])})]) {
      assert.equal(ids(result)[0],expected,text);
      assert.ok(other.every(id=>!ids(result).includes(id)),text);
    }
  }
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

test('only original situation descriptions are embedded, never any pairing content', async () => {
  assert.equal(readings.length,36);
  assert.equal(new Set(readings.map(x=>x.ref)).size,36);
  assert.equal(new Set(readings.map(x=>x.song)).size,36);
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

test('current feelings survive corrections, coordinated negation and prayer requests', async () => {
  const cases = [
    ["I’m not angry or anxious, I’m feeling knackered", 'tired', ['angry', 'worried']],
    ["I don't feel low any more. I'm glad today", 'hopeful', ['sad']],
    ['I no dey vex. I dey fear for my family', 'worried', ['angry']],
    ['I used to be lonely but now I am at peace', 'peaceful', ['lonely']],
    ['Lord, grant me joy and peace. I feel so isolated', 'lonely', ['hopeful', 'peaceful']],
    ['I feel scared, please help me to be calm', 'worried', ['peaceful']],
    ['I was anxious but I am grateful', 'grateful', ['worried']],
    ['I am not angry. Actually, I am really angry', 'angry', []],
  ];
  // High equal cosine scores simulate a model unable to resolve the context.
  const embed = async items => items.map(() => [1, 0]);
  for (const [input, primary, rejected] of cases) {
    for (const result of [fallback(input), await suggest(input, { embed })]) {
      assert.equal(ids(result)[0], primary, input);
      for (const id of rejected) assert.ok(!ids(result).includes(id), input + ' excluded ' + id);
    }
  }
});

test('life events, uncertainty and common idioms are distinguished locally', () => {
  for (const [input, expected] of [
    ['I lost my little brother this spring', 'sad'],
    ['I lost my temper this morning', 'angry'],
    ['I feel lost in my faith just now', 'lost'],
    ['I have no money left for groceries', 'financial'],
    ['I am on the fence about moving in with him', 'uncertain'],
    ['I felt gutted today', 'sad'],
    ['I’ve been running on empty since the school run', 'tired'],
    ['I feel so homesick at uni', 'lonely'],
    ['I’m still waiting for the offer', 'uncertain'],
    ['Thank God for bringing my sister back', 'grateful'],
    ['I managed to calm down', 'peaceful'],
  ]) assert.equal(ids(fallback(input))[0], expected, input);
});

test('no signal and spoken fillers invite clarification', async () => {
  for (const input of ['um, hmm', 'hello', '🧡', '...', 'I feel okay', 'uh']) {
    assert.equal(ids(fallback(input))[0], 'uncertain', input);
    const result = await suggest(input, { embed: async batch => batch.map(() => [1, 0]) });
    assert.equal(ids(result)[0], 'uncertain', input);
  }
});

test('additional urgent phrases bypass both models without echoing text', async () => {
  let embeddings = 0;
  for (const input of [
    'I don’t feel safe right now', "I can't keep myself safe",
    'I am thinking about ending it all', 'I no longer want to live',
    "I don't see a reason to live", 'I want to take my life',
    'I have been cutting myself', 'I wish I would not wake up',
  ]) {
    const expected = { source: 'support', options: [] };
    assert.deepEqual(fallback(input), expected);
    assert.deepEqual(await suggest(input, { embed: () => { embeddings++; } }), expected);
  }
  assert.equal(embeddings, 0);
  for (const input of ['His words hurt me', 'I feel safe here', 'I am cutting costs']) {
    assert.notEqual(fallback(input).source, 'support', input);
  }
});
