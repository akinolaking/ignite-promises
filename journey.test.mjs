import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleFeeling, snapshot, filterJourney, clearEntries, mergeEntry, saveEntry, savePreferences } from './modules/journey/index.mjs';

const first = { moodId: 'worried', day: '2026-12-12', ref: 'Psalm 46:1' };
const updated = { ...first, moodId: 'sad', ref: 'Psalm 147:3' };
const profile = { name: 'Ada', scene: 'blue', goal: 5, showScore: false };

test('one entry per day, newest first, without changing the previous history', () => {
  const yesterday = { ...first, day: '2026-12-13' };
  const history = Object.freeze([first, yesterday, first]);
  const next = mergeEntry(history, updated);
  assert.deepEqual(next, [yesterday, { ...updated, reflection: '' }]);
  assert.deepEqual(history, [first, yesterday, first]);
});

test('guest changes stay local and replacing a reading keeps the existing reflection', async () => {
  const entries = await saveEntry([], { ...first, reflection: '  My note  ', transcript: 'never keep' });
  assert.deepEqual(entries, [{ ...first, reflection: 'My note' }]);
  const next = await saveEntry(entries, updated);
  assert.deepEqual(next, [{ ...updated, reflection: 'My note' }]);
  assert.deepEqual(await savePreferences(profile), profile);
  assert.deepEqual(await clearEntries(), []);
  assert.equal(next.length, 1);
});

test('authenticated writes send only confirmed values and keep the server-generated entry ID', async () => {
  const requests = [];
  const api = async (...args) => {
    requests.push(args);
    return args[1] === 'DELETE' ? {deleted:true} : { ...args[2], id: 'saved' };
  };
  const rows = await saveEntry([], { ...first, reflection: '  ', transcript: 'private', owner: 'wrong' }, api);
  assert.deepEqual(rows, [{ ...first, reflection: '', id: 'saved' }]);
  await saveEntry(rows, { ...updated, reflection: '  New note  ' }, api);
  assert.deepEqual(await savePreferences({ ...profile, adFree: true, token: 'private' }, api), profile);
  assert.deepEqual(await clearEntries(api), []);
  assert.deepEqual(requests, [
    ['/api/entries', 'POST', first],
    ['/api/entries', 'POST', { ...updated, reflection: 'New note' }],
    ['/api/me', 'PUT', { profile }],
    ['/api/entries', 'DELETE'],
  ]);
});

test('cancellation and mismatched saves never commit guest changes or overwrite history', async () => {
  const history = [first];
  const aborted = new DOMException('Session changed', 'AbortError');
  const cancel = async () => { throw aborted; };
  await assert.rejects(saveEntry(history, updated, cancel), error => error === aborted);
  await assert.rejects(savePreferences(profile, cancel), error => error === aborted);
  await assert.rejects(clearEntries(cancel), error => error === aborted);
  await assert.rejects(saveEntry(history, updated, async () => first), /verify/);
  await assert.rejects(savePreferences(profile, async () => ({profile:{...profile,goal:2}})), /verify/);
  await assert.rejects(clearEntries(async () => ({deleted:false})), /verify/);
  assert.deepEqual(history, [first]);
});

import { characterCount, journalLimit, recap, downloadJourney } from './modules/journey/index.mjs';
import { historyWindow, confirmedEntry, preferences } from './server/modules/journey/service.mjs';

test('journal limits count visible characters and reject excessive input without altering the original', async () => {
  const family = '👨‍👩‍👧‍👧';
  assert.equal(characterCount('e\u0301' + family + '🇬🇧'), 3);
  assert.equal(journalLimit('true'), 140);
  assert.equal(journalLimit(true), 2000);
  for (const n of [139, 140, 141, 250, 251, 2000, 2001]) {
    const row = { ...first, reflection: family.repeat(n) };
    const validate = pro => confirmedEntry(row, [{id:first.moodId,ref:first.ref}], journalLimit(pro), characterCount);
    for (const pro of [true, false]) {
      if (n > journalLimit(pro)) assert.throws(() => validate(pro), { status:400 });
      else assert.deepEqual(validate(pro), row);
    }
  }
  await assert.rejects(saveEntry([], { ...first, reflection: family.repeat(141) }), /too long/);
  for (const note of ['\u0000', '\uD800', 'x' + '\u0301'.repeat(32000)]) {
    assert.throws(() => confirmedEntry({ ...first, reflection:note }, [{id:first.moodId,ref:first.ref}], 140, characterCount));
  }
});

test('subscription window is inclusive and based on local calendar dates across daylight saving boundaries', () => {
  const now = new Date('2026-03-29T23:35:00Z');
  assert.deepEqual(historyWindow('Europe/London', now), { first:'2026-03-01', today:'2026-03-30' });
  assert.deepEqual(historyWindow('America/New_York', now), { first:'2026-02-28', today:'2026-03-29' });
  assert.throws(() => historyWindow('not/a/timezone', now));
  assert.throws(() => historyWindow('2020-01-01', now));
});

test('translation preferences and summary data exclude unauthorised fields and raw reflection text', async () => {
  for (const translation of ['KJV', 'NKJV', 'AMP', 'NIV', 'TPT']) {
    assert.deepEqual(await savePreferences(preferences({translation})), {translation});
  }
  for (const translation of ['AMPC', 'https://example.test', '']) assert.throws(() => preferences({translation}));
  const rows = [
    { ...first, reflection:'personal words' }, { ...first, day:'2026-11-29' },
    { ...updated, day:'2026-01-01' }, { ...updated, day:'2025-12-31' }
  ];
  assert.equal(recap(rows, 'week', '2026-12-14').count, 1);
  assert.equal(recap(rows, 'month', '2026-12-14').count, 2);
  const year = recap(rows, 'year', '2026-12-14');
  assert.equal(year.count, 3);
  assert.deepEqual(year.feelings, [{moodId:'worried',count:2},{moodId:'sad',count:1}]);
  assert.equal(year.reference,'Psalm 46:1');
  assert.ok(!JSON.stringify(year).includes('personal words'));
});

test('owner export fails closed after switching accounts and rejects repeated cursors', async () => {
  let current = true;
  await assert.rejects(downloadJourney(async () => {
    current = false;
    return {sync:true,history:[first]};
  }, () => current));
  await assert.rejects(downloadJourney(async () => ({
    sync:true, history:[first], nextBefore:first.day
  })), /cursor|page/);
});


test('multiple feelings lead a single reading, are counted once each and search stays local', async () => {
  const ids = ['sad','worried','hopeful','tired'].reduce(toggleFeeling,[]);
  assert.deepEqual(ids,['tired','hopeful','worried','sad']);
  assert.equal(toggleFeeling(ids,'grateful'),ids);
  const moodIds = toggleFeeling(ids,'tired');
  const context = snapshot({id:'hopeful',moodIds,ownFeeling:'Homesick',prayer:'Lord, guide me. Amen.',prayerSource:'Your own words'},'AMP');
  const row = { ...first, moodId:'hopeful',context };
  const [saved] = await saveEntry([], {...row,context:{...context,transcript:'never saved'}});
  assert.deepEqual(saved.context,context);
  for (const text of ['Homesick','guide','SAD','AMP']) assert.equal(filterJourney([saved],text,'2026',x=>x).length,1);
  assert.equal(filterJourney([saved],'guide','2025',x=>x).length,0);
  const summary = recap([saved],'month',first.day);
  assert.equal(summary.count,1);
  assert.deepEqual(summary.feelings,moodIds.map(moodId=>({moodId,count:1})));
  assert.doesNotMatch(JSON.stringify(summary),/Homesick|guide|never saved/);
  await assert.rejects(saveEntry([],row,async()=>({...row,context:null})), /verify/);
});

test('invalid reading details and hidden inputs cannot enter a saved journey', () => {
  const moods=['worried','tired','sad','peaceful','lost'].map(id=>({id,ref:first.ref}));
  const context={moodIds:['worried','tired'],ownFeeling:'Homesick',translation:'KJV',prayer:'Lord, help me. Amen.',source:'Your own words'};
  assert.deepEqual(confirmedEntry({...first,context},moods).context,context);
  for (const change of [
    {moodIds:[]}, {moodIds:['tired','worried']}, {moodIds:['worried','unknown']}, {moodIds:['worried','worried']},
    {moodIds:moods.map(row=>row.id)}, {translation:'bogus'}, {prayer:'x'.repeat(701)}, {prayer:' '}, {source:'spoof'},
    {ownFeeling:'x'.repeat(61)}, {ownFeeling:'a\u202eb'}, {prayer:'boom\u0000'}, {transcript:'never store'}
  ]) assert.throws(()=>confirmedEntry({...first,context:{...context,...change}},moods));
});

test('Build23 owner export includes private feedback pages without reader identity',async()=>{
 const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
 const requests=[];
 const api=async path=>{
  requests.push(path);
  if(path==='/api/me?export=1')return {sync:true,profile:{name:'A'},history:[],nextBefore:null};
  if(path==='/api/today?scope=votes')return {votes:[{id:a,direction:'up'}],next:a};
  if(path==='/api/today?scope=votes&after='+a)return {votes:[{id:b,direction:'down'}],next:null};
  assert.fail(path);
 };
 const result=await downloadJourney(api,()=>true,{includingTodayVotes:true});
 assert.deepEqual(result,{profile:{name:'A'},history:[],todayVotes:[{id:a,direction:'up'},{id:b,direction:'down'}]});
 assert.equal(requests.length,3);
 await assert.rejects(downloadJourney(async path=>path.startsWith('/api/me')?{sync:true,profile:{},history:[],nextBefore:null}:{votes:[{id:a,direction:'up'}],next:a},()=>true,{includingTodayVotes:true}),/Invalid feedback export page/);
});
