import test from 'node:test';
import assert from 'node:assert/strict';
import { preferences, confirmedEntry, readBody } from './api/_lib/server.mjs';
import { moods } from './catalogue.mjs';
import me from './api/me.mjs';
import entries from './api/entries.mjs';
import config from './api/config.mjs';
import media from './api/media.mjs';

async function handle(fn, url, method = 'GET', headers = {}) {
  const out = {};
  await fn({ method, url, headers }, {
    setHeader(k, v) { out[k] = v; },
    status(status) { out.status = status; return this; },
    json(value) { out.body = value; }
  });
  assert.equal(out['Cache-Control'], 'private, no-store');
  return out;
}

function env(t, fields) {
  for (const [k, v] of Object.entries(fields)) {
    const old = process.env[k];
    if (v === null) delete process.env[k]; else process.env[k] = v;
    t.after(() => { if (old === undefined) delete process.env[k]; else process.env[k] = old; });
  }
}

test('guest mode exposes no credentials, accidental cookies do not authorise writes', async t => {
  env(t, { CLERK_PUBLISHABLE_KEY: null, CLERK_SECRET_KEY: 'not-exposed' });
  assert.deepEqual((await handle(config, '/api/config')).body, { clerkPublishableKey: null });
  assert.equal((await handle(me, '/api/me')).status, 401);
  assert.equal((await handle(entries, '/api/entries', 'DELETE', { cookie: 'a=b' })).status, 401);
  assert.equal((await handle(entries, '/api/entries')).status, 405);
});

test('preferences reject plan changes, unknown fields and invalid goals', () => {
  const profile = { name: 'Ada', goal: 7, scene: 'night', showScore: false, tradition: 'Other' };
  assert.deepEqual(preferences(profile), profile);
  for (const invalid of [{ goal: 8 }, { goal: 1.5 }, { adFree: true }, { transcript: 'private' }, { scene: 'unknown' }]) {
    assert.throws(() => preferences(invalid), { status: 400 });
  }
});

test('only confirmed catalogue references, local dates and intentional reflections', () => {
  const valid = { moodId: 'worried', day: '2026-12-13', ref: 'Psalm 46:1' };
  assert.deepEqual(confirmedEntry(valid, moods), { ...valid, reflection: '' });
  for (const override of [{ ref: 'No verse' }, { day: '2026-02-29' }, { moodId: 'other' }, { reflection: 'x'.repeat(2001) }]) {
    assert.throws(() => confirmedEntry({ ...valid, ...override }, moods), { status: 400 });
  }
  const req = { headers: { 'content-type': 'application/json' }, body: { ...valid, transcript: 'private' } };
  assert.throws(() => readBody(req, Object.keys(valid)), { status: 400 });
});

test('unconfigured media works without fetching or accepting private input', async t => {
  env(t, { YVP_APP_KEY: null, SPOTIFY_CLIENT_ID: null });
  const mockFetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected'); });
  for (const mood of moods) {
    const { body } = await handle(media, '/api/media?id=' + mood.id);
    assert.equal(body.verse, mood.verse);
    assert.equal(body.ref, mood.ref);
    assert.equal(body.artist, mood.artist);
    assert.match(body.spotifyUrl, /^https:\/\/open\.spotify\.com\//);
  }
  assert.equal((await handle(media, '/api/media?id=worried&transcript=private')).status, 400);
  assert.equal((await handle(media, '/api/media?id=unknown')).status, 400);
  assert.equal(mockFetch.mock.callCount(), 0);
});

test('YouVersion and Spotify lookup only send the approved reference and track', async t => {
  env(t, { YVP_APP_KEY: 'test', SPOTIFY_CLIENT_ID: 'sample', SPOTIFY_CLIENT_SECRET: 'private' });
  const track = moods.find(m => m.id === 'worried');
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    urls.push(url);
    if (url.startsWith('https://api.youversion.com/')) {
      assert.equal(opts.headers['x-yvp-app-key'], 'test');
      return Response.json({ id: 'PSA.46.1', content: track.verse });
    }
    if (url.includes('/api/token')) return Response.json({ access_token: 'sample-token', expires_in: 3600 });
    assert.equal(opts.headers.Authorization, 'Bearer sample-token');
    return Response.json({ name: 'Still - Live', artists: [{ name: track.artist }],
      external_urls: { spotify: 'https://open.spotify.com/track/' + track.trackId } });
  });
  const { body } = await handle(media, '/api/media?id=worried');
  assert.equal(body.version, 'WEBUS');
  assert.equal(body.song, 'Still - Live');
  assert.ok(urls.some(u => u.endsWith('PSA.46.1?format=text')));
  assert.ok(urls.some(u => u.includes('/tracks/' + track.trackId)));
  assert.doesNotMatch(urls.join(' '), /worried|private/);
});

test('configured accounts reject untrusted origins and invalid bearer tokens', async t => {
  const origin = 'https://example.com';
  const key = 'pk_test_' + Buffer.from('test.clerk.accounts.dev$').toString('base64');
  env(t, { VERCEL_ENV: 'preview', CLERK_SECRET_KEY: 'fake', CLERK_PUBLISHABLE_KEY: key, APP_ORIGIN: origin });
  t.mock.method(globalThis, 'fetch', async () => { throw Error('No network in tests'); });
  assert.deepEqual((await handle(config, '/api/config')).body, { clerkPublishableKey: key });
  const authorization = 'Bearer not-a-session';
  assert.equal((await handle(me, '/api/me', 'GET', { authorization, origin: 'https://other.example' })).status, 401);
  assert.equal((await handle(me, '/api/me', 'GET', { authorization, origin })).status, 401);
});

test('production requires the explicit apex origin and its live Clerk instance', async t => {
  const origin = 'https://mypromises.xyz';
  const key = 'pk_live_' + btoa('clerk.mypromises.xyz$');
  const live = {
    VERCEL_ENV: 'production', VERCEL_URL: 'generated.vercel.app', APP_ORIGIN: origin,
    CLERK_PUBLISHABLE_KEY: key, CLERK_SECRET_KEY: 'sk_live_fixture'
  };
  env(t, live);
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network'); });
  const authorization = 'Bearer example';
  assert.deepEqual((await handle(config, '/api/config')).body, { clerkPublishableKey: key });
  for (const untrusted of ['https://www.mypromises.xyz', origin + '.example.org', 'https://generated.vercel.app', 'null', '']) {
    assert.equal((await handle(me, '/api/me', 'GET', { authorization, origin: untrusted })).status, 401);
  }
  for (const invalid of [
    { APP_ORIGIN: '' }, { APP_ORIGIN: 'invalid' }, { APP_ORIGIN: origin + '/' },
    { APP_ORIGIN: 'http://mypromises.xyz' }, { APP_ORIGIN: origin + ',https://generated.vercel.app' },
    { CLERK_SECRET_KEY: 'sk_test_fixture' }, { CLERK_SECRET_KEY: 'sk_live_' },
    { CLERK_PUBLISHABLE_KEY: key.replace('pk_live_', 'pk_test_') },
    { CLERK_PUBLISHABLE_KEY: 'pk_live_' + btoa('clerk.other.example$') },
    { VERCEL_ENV: 'preview', CLERK_SECRET_KEY: 'sk_test_fixture' }
  ]) {
    Object.assign(process.env, live, invalid);
    assert.deepEqual((await handle(config, '/api/config')).body, { clerkPublishableKey: null });
    assert.equal((await handle(me, '/api/me', 'GET', { authorization, origin })).status, 503);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('alternate pairings resolve the intended passage and cannot be saved against another theme', async t => {
  const {readings}=await import('./pairings.mjs');
  env(t,{YVP_APP_KEY:null,SPOTIFY_CLIENT_ID:null});
  for(const item of readings){
    const { body }=await handle(media,'/api/media?id='+item.key);
    assert.equal(body.ref,item.ref);
    assert.equal(body.song,item.song);
    const row={day:'2026-12-14',moodId:item.id,ref:item.ref};
    assert.equal(confirmedEntry(row,readings).ref,item.ref);
    assert.throws(()=>confirmedEntry({...row,moodId:item.id==='tired'?'sad':'tired'},readings),{status:400});
  }
});

test('Spotify denial keeps the curated song, then restores a direct link when search succeeds', async t => {
  env(t, { YVP_APP_KEY: null, SPOTIFY_CLIENT_ID: 'search-test', SPOTIFY_CLIENT_SECRET: 'example' });
  const song = moods.find(m => m.id === 'grateful');
  const link = 'https://open.spotify.com/track/' + 'a'.repeat(22);
  let searches = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/api/token')) return Response.json({ access_token: 'test-token', expires_in: 3600 });
    const search = new URL(url);
    assert.equal(search.pathname, '/v1/search');
    assert.equal(search.searchParams.get('q'), 'track:' + song.song + ' artist:' + song.artist);
    if (++searches === 1) return new Response('Premium required', { status: 403 });
    const match = { name: song.song, artists: [{ name: song.artist }], external_urls: { spotify: link } };
    return Response.json({ tracks: { items: [
      { ...match, explicit: true, external_urls: { spotify: link.replace(/a+$/, 'b'.repeat(22)) } },
      match
    ] } });
  });
  const first = await handle(media, '/api/media?id=grateful');
  assert.equal(first.status, 200);
  assert.equal(first.body.song, song.song);
  assert.equal(first.body.spotifyUrl, 'https://open.spotify.com/search/' + encodeURIComponent(song.song+' '+song.artist));
  const second = await handle(media, '/api/media?id=grateful');
  assert.equal(searches, 2);
  assert.equal(second.body.spotifyUrl, link);
});
