import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseReading, localMedia, resolveMedia } from './modules/recommendations/index.mjs';

const picked = chooseReading('grateful');
const reference = localMedia(picked);

test('a media request uses only the confirmed public catalogue ID', async () => {
  const requests = [];
  const result = await resolveMedia({ ...picked, reflection: 'sample', prompt: 'sample' }, async (...args) => {
    requests.push(args);
    return { ...reference, verse: 'Provider passage', prayer: 'Do not substitute', reflection: 'Do not expose' };
  });
  assert.deepEqual(requests, [['/api/media?id=grateful']]);
  assert.deepEqual(result, { ...reference, verse: 'Provider passage' });
  await assert.rejects(resolveMedia({ ...picked, key: 'unknown' }, () => assert.fail('Unexpected request')), /Unknown/);
});
test('wrong references, unrelated links and unavailable providers use the offline pairing', async () => {
  for (const extra of [{ ref: 'different' }, { spotifyUrl: 'https://example.org/' },
    { bibleUrl: 'https://example.org/' }, { verse: '' }]) {
    assert.deepEqual(await resolveMedia(picked, async () => ({ ...reference, song: 'Changed', ...extra })), reference);
  }
  assert.deepEqual(await resolveMedia(picked, async () => { throw Error('offline'); }), reference);
});
