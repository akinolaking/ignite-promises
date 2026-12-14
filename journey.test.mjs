import test from 'node:test';
import assert from 'node:assert/strict';
import { clearEntries, mergeEntry, saveEntry, savePreferences } from './modules/journey/index.mjs';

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
    return { ...args[2], id: 'saved' };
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
  assert.deepEqual(history, [first]);
});
