import test from 'node:test';
import assert from 'node:assert/strict';
import { preferences, confirmedEntry } from './server/modules/journey/service.mjs';
import { readBody, router } from './server/shared/http.mjs';
import { moods, readings } from './modules/recommendations/index.mjs';
import { createApp } from './server/app.mjs';
import api from './api/index.mjs';

async function handle(fn, url, method = 'GET', headers = {}, body) {
  const out = {};
  await fn({ method, url, headers, body }, {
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

function providerEvents(t, level = 'info') {
  const log = t.mock.method(console, level, () => {});
  return () => log.mock.calls.map(call => {
    assert.equal(call.arguments.length, 1);
    return JSON.parse(call.arguments[0]);
  });
}

test('guest mode exposes no credentials, accidental cookies do not authorise writes', async t => {
  env(t, { CLERK_PUBLISHABLE_KEY: null, CLERK_SECRET_KEY: 'not-exposed' });
  assert.deepEqual((await handle(api, '/api/config')).body, { clerkPublishableKey: null });
  assert.equal((await handle(api, '/api/me')).status, 401);
  assert.equal((await handle(api, '/api/entries', 'DELETE', { cookie: 'a=b' })).status, 401);
  assert.equal((await handle(api, '/api/entries')).status, 405);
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
  const events = providerEvents(t);
  env(t, { YVP_APP_KEY: null, SPOTIFY_CLIENT_ID: null });
  const mockFetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected'); });
  for (const mood of moods) {
    const { body } = await handle(api, '/api/media?id=' + mood.id);
    assert.equal(body.verse, mood.verse);
    assert.equal(body.ref, mood.ref);
    assert.equal(body.artist, mood.artist);
    assert.deepEqual(body.sources, { scripture: 'catalogue', music: 'catalogue' });
    assert.match(body.spotifyUrl, /^https:\/\/open\.spotify\.com\//);
  }
  assert.equal((await handle(api, '/api/media?id=worried&transcript=private')).status, 400);
  assert.equal((await handle(api, '/api/media?id=unknown')).status, 400);
  assert.equal(mockFetch.mock.callCount(), 0);
  assert.deepEqual(events(), moods.map(() => ({
    event: 'media.providers', youversion: 'missing_config', spotify: 'missing_config'
  })));
});

test('YouVersion and Spotify lookup only send the approved reference and track', async t => {
  const events = providerEvents(t);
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
    return Response.json({ name: 'Still - Live', duration_ms: 314008, artists: [{ name: track.artist }],
      external_urls: { spotify: 'https://open.spotify.com/track/' + track.trackId } });
  });
  const { body } = await handle(api, '/api/media?id=worried');
  assert.equal(body.version, 'WEBUS');
  assert.equal(body.song, 'Still - Live');
  assert.equal(body.durationMs, 314008);
  assert.deepEqual(body.sources, { scripture: 'youversion', music: 'spotify' });
  assert.deepEqual(events(), [{ event: 'media.providers', youversion: 'ok', spotify: 'ok' }]);
  assert.ok(urls.some(u => u.endsWith('PSA.46.1?format=text')));
  assert.ok(urls.some(u => u.includes('/tracks/' + track.trackId)));
  assert.doesNotMatch(urls.join(' '), /worried|private/);
});

test('configured accounts reject untrusted origins and invalid bearer tokens', async t => {
  const origin = 'https://example.com';
  const key = 'pk_test_' + Buffer.from('test.clerk.accounts.dev$').toString('base64');
  env(t, { VERCEL_ENV: 'preview', CLERK_SECRET_KEY: 'fake', CLERK_PUBLISHABLE_KEY: key, APP_ORIGIN: origin });
  t.mock.method(globalThis, 'fetch', async () => { throw Error('No network in tests'); });
  assert.deepEqual((await handle(api, '/api/config')).body, { clerkPublishableKey: key });
  const authorization = 'Bearer not-a-session';
  assert.equal((await handle(api, '/api/me', 'GET', { authorization, origin: 'https://other.example' })).status, 401);
  assert.equal((await handle(api, '/api/me', 'GET', { authorization, origin })).status, 401);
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
  assert.deepEqual((await handle(api, '/api/config')).body, { clerkPublishableKey: key });
  for (const untrusted of ['https://www.mypromises.xyz', origin + '.example.org', 'https://generated.vercel.app', 'null', '']) {
    assert.equal((await handle(api, '/api/me', 'GET', { authorization, origin: untrusted })).status, 401);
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
    assert.deepEqual((await handle(api, '/api/config')).body, { clerkPublishableKey: null });
    assert.equal((await handle(api, '/api/me', 'GET', { authorization, origin })).status, 503);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('alternate pairings resolve the intended passage and cannot be saved against another theme', async t => {
  providerEvents(t);
  env(t,{YVP_APP_KEY:null,SPOTIFY_CLIENT_ID:null});
  for(const item of readings){
    const { body }=await handle(api,'/api/media?id='+item.key);
    assert.equal(body.ref,item.ref);
    assert.equal(body.song,item.song);
    const row={day:'2026-12-14',moodId:item.id,ref:item.ref};
    assert.equal(confirmedEntry(row,readings).ref,item.ref);
    assert.throws(()=>confirmedEntry({...row,moodId:item.id==='tired'?'sad':'tired'},readings),{status:400});
  }
});

test('Spotify denial keeps the curated song, then restores a direct link when search succeeds', async t => {
  const events = providerEvents(t);
  const warnings = providerEvents(t, 'warn');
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
  const first = await handle(api, '/api/media?id=grateful');
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.sources, { scripture: 'catalogue', music: 'catalogue' });
  assert.equal(first.body.song, song.song);
  assert.equal(Object.hasOwn(first.body,'durationMs'),false);
  assert.equal(first.body.spotifyUrl, 'https://open.spotify.com/search/' + encodeURIComponent(song.song+' '+song.artist));
  const second = await handle(api, '/api/media?id=grateful');
  assert.equal(searches, 2);
  assert.deepEqual(warnings(), [{ event: 'media.request_failed', stage: 'spotify.search', status: 403 }]);
  assert.equal(second.body.spotifyUrl, link);
  assert.deepEqual(second.body.sources, { scripture: 'catalogue', music: 'spotify' });
  assert.deepEqual(events(), [
    { event: 'media.providers', youversion: 'missing_config', spotify: 'unavailable' },
    { event: 'media.providers', youversion: 'missing_config', spotify: 'ok' }
  ]);
});

test('single Node router preserves parameter checks, methods and authentication after rewrites', async t => {
  providerEvents(t);
  env(t, { YVP_APP_KEY: null, SPOTIFY_CLIENT_ID: null, CLERK_PUBLISHABLE_KEY: null });
  for (const [route, query, expected] of [
    ['config', '', 200], ['billing','',401], ['partners','',401], ['cockpit','',401], ['me', '&access=1', 401], ['entries', '', 405],
    ['live', '&code=bad', 400], ['media', '&id=worried', 200]
  ]) {
    const direct = await handle(api, '/api/' + route + query.replace('&', '?'));
    assert.equal(direct.status, expected);
    for (const target of ['/api', '/api/', '/api/index']) {
      assert.deepEqual(await handle(api, target + '?__action=' + route + query), direct);
    }
  }
  for (const path of [
    '/api?__action=media&id=worried&id=sad', '/api?__action=media&__action=media&id=worried',
    '/api/me?__action=media&id=worried', '/api?__action=live&code=ABC123&token=invalid',
    '/api?__action=media&id=worried&transcript=private'
  ]) assert.equal((await handle(api, path)).status, 400);
  for (const path of ['/api', '/api/unknown', '/api?__action=constructor', '/api/live/nested']) {
    assert.equal((await handle(api, path)).status, 404);
  }
  assert.equal((await handle(api, '/api?__action=entries', 'DELETE')).status, 401);
  assert.equal((await handle(api, '/api?__action=live', 'POST', { 'content-type': 'application/json' },
    { action: 'create', title: 'Service' })).status, 401);
  assert.throws(() => router([{ me() {} }, { me() {} }]), /Invalid route/);
});

test('only verified user identity can reach a journey store and only validated fields are written', async () => {
  const contexts = [], calls = [];
  const app = createApp({
    readProPolicy:async()=>true,
    clerk: {
      publicKey: () => null,
      billingEnabled: () => false,
      verify: async () => ({ user: {}, userId: 'verified' })
    },
    hasDatabase: () => true,
    connect: async context => {
      contexts.push(context);
      return async (_strings, ...values) => { calls.push(values); return [{ id: 'saved' }]; };
    }
  });
  const headers = { 'content-type': 'application/json' };
  const entry = { moodId: 'worried', day: new Date().toISOString().slice(0,10), ref: 'Psalm 46:1', reflection: '  Sample  ' };
  const post = data => handle(app, '/api?__action=entries', 'POST', headers, JSON.stringify(data));
  for (const patch of [{ userId: 'other' }, { ref: 'unknown' }, { day: '2026-02-30' }, { transcript: 'private' }]) {
    assert.equal((await post({ ...entry, ...patch })).status, 400);
  }
  assert.equal((await handle(app, '/api/me', 'PUT', headers, { profile: { adFree: true } })).status, 400);
  assert.equal((await handle(app, '/api/me?access=1')).status, 200);
  assert.deepEqual(contexts, []);
  assert.deepEqual((await post(entry)).body, { id: 'saved' });
  assert.deepEqual(contexts, [{ userId: 'verified' }]);
  assert.deepEqual(calls, [['verified', new Date().toISOString().slice(0,10), 'worried', 'Psalm 46:1', 'Sample', null]]);
});

test('provider contracts cannot receive a check-in or serialize provider errors', async t => {
  const events = providerEvents(t);
  const calls = [];
  const app = createApp({ providers: {
    passage: (...args) => { calls.push(args); throw Error('secret'); },
    track: (...args) => { calls.push(args); return { song: 'Still', artist: 'Hillsong Worship', debug: 'secret' }; }
  } });
  const headers = { authorization: 'Bearer secret', cookie: 'prompt=private' };
  const invalid = await handle(app, '/api/media?id=worried&prompt=secret', 'GET', headers);
  assert.equal(invalid.status, 400);
  assert.deepEqual(calls, []);
  const { body } = await handle(app, '/api/media?id=worried', 'GET', headers);
  const item = readings.find(row => row.key === 'worried');
  assert.deepEqual(calls, [['PSA.46.1'], [{ song: item.song, artist: item.artist, trackId: item.trackId }]]);
  assert.equal(body.verse, item.verse);
  assert.equal(body.version, 'WEB');
  assert.deepEqual(body.sources, { scripture: 'catalogue', music: 'catalogue' });
  assert.deepEqual(events(), [{ event: 'media.providers', youversion: 'unavailable', spotify: 'no_match' }]);
  assert.doesNotMatch(JSON.stringify(body), /secret|prompt|debug|token/);
});

test('parallel media lookups distinguish each source without logging the selected content', async t => {
  const events = providerEvents(t);
  const pending = Promise.withResolvers();
  let started = false;
  const app = createApp({ providers: {
    passage: () => pending.promise,
    track: async () => { started = true; return null; }
  } });
  const response = handle(app, '/api/media?id=worried', 'GET', { authorization: 'Bearer secret' });
  assert.equal(started, true, 'track lookup must start while the passage is pending');
  pending.resolve({ verse: 'Sample text', version: 'WEBUS', attribution: 'YouVersion', debug: 'secret' });
  const { body } = await response;
  assert.equal(body.verse, 'Sample text');
  assert.deepEqual(body.sources, { scripture: 'youversion', music: 'catalogue' });
  assert.doesNotMatch(JSON.stringify(body), /secret|debug/);
  assert.deepEqual(events(), [{ event: 'media.providers', youversion: 'ok', spotify: 'no_match' }]);
});

test('Vercel link metadata never grants account access or changes a media selection', async t => {
  providerEvents(t);
  const app = createApp({ providers: { passage: () => null, track: () => null } });
  const shared = '_vercel_share=example';
  const regular = await handle(app, '/api/media?id=grateful');
  assert.equal(regular.status, 200);
  assert.deepEqual(await handle(app, '/api?__action=media&id=grateful&' + shared), regular);
  assert.equal((await handle(app, '/api/me?' + shared)).status, 401);
  assert.equal((await handle(app, '/api/media?id=grateful&' + shared + '&' + shared)).status, 400);
  assert.equal((await handle(app, '/api/media?id=grateful&' + shared + '&entry=private')).status, 400);
});

test('Vercel named captures preserve media and room query parameters without route overrides', async t => {
  providerEvents(t);
  const app = createApp({ providers: { passage: () => null, track: () => null }, connect: async () => {
    throw new Error('No live database in this test');
  } });
  const media = await handle(app, '/api/media?id=grateful');
  assert.equal(media.status, 200);
  assert.deepEqual(await handle(app, '/api?__action=media&id=grateful&action=media'), media);
  assert.deepEqual(await handle(app, '/api/media?id=grateful&action=media'), media);
  assert.deepEqual(await handle(app, '/api?__action=live&code=ABC234&action=live'),
    await handle(app, '/api/live?code=ABC234'));
  assert.equal((await handle(app, '/api/media?id=grateful&action=me')).status, 400);
  assert.equal((await handle(app, '/api/media?id=grateful&action=media&action=media')).status, 400);
  assert.equal((await handle(app, '/api?action=media&id=grateful')).status, 404);
});

test('provider diagnostics emit only fixed stages and statuses, including timeout and HTTP failure', async t => {
  providerEvents(t);
  const warnings = providerEvents(t, 'warn');
  env(t, { YVP_APP_KEY: null, SPOTIFY_CLIENT_ID: 'oauth-failure', SPOTIFY_CLIENT_SECRET: 'fixture-secret' });
  let attempt = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    switch (++attempt) {
      case 1: return new Response('fixture-secret', { status: 401 });
      case 2: return Response.json({ access_token: 'fixture-secret', expires_in: 3600 });
      case 3: return new Response('fixture-secret', { status: 429 });
      case 4: throw new DOMException('fixture-secret', 'TimeoutError');
      case 5: throw Error('fixture-secret');
    }
    throw Error('Unexpected request');
  });
  const probe = async () => {
    const { status, body } = await handle(api, '/api/media?id=worried', 'GET', { authorization: 'Bearer fixture-secret' });
    assert.equal(status, 200);
    assert.deepEqual(body.sources, { scripture: 'catalogue', music: 'catalogue' });
    assert.doesNotMatch(JSON.stringify(body), /fixture-secret|request_failed|oauth|timeout/);
  };
  await probe(); // OAuth rejected.
  await probe(); // Token issued, then track request rate limited.
  delete process.env.SPOTIFY_CLIENT_ID;
  process.env.YVP_APP_KEY = 'fixture-secret';
  await probe(); // Timeout.
  await probe(); // No response.
  assert.equal(attempt, 5);
  assert.deepEqual(warnings(), [
    { event: 'media.request_failed', stage: 'spotify.oauth', status: 401 },
    { event: 'media.request_failed', stage: 'spotify.track', status: 429 },
    { event: 'media.request_failed', stage: 'youversion.passage', status: 'timeout' },
    { event: 'media.request_failed', stage: 'youversion.passage', status: 0 }
  ]);
});

test('Spotify verifies the artist and release for each of the five edition aliases before handing off the original pairing',async t=>{
  const {track}=await import('./server/modules/media/providers/spotify.mjs');
  const {resolveMedia}=await import('./modules/recommendations/index.mjs');
  providerEvents(t);
  env(t,{YVP_APP_KEY:null,SPOTIFY_CLIENT_ID:'edition-fixture',SPOTIFY_CLIENT_SECRET:'fixture',SPOTIFY_MARKET:'GB'});
  let result,override,searches;
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/api/token'))return Response.json({access_token:'fixture',expires_in:3600});
    const uri=new URL(url);
    assert.equal(uri.hostname,'api.spotify.com');
    assert.equal(uri.searchParams.get('market'),'GB');
    const id=uri.pathname.startsWith('/v1/tracks/')?uri.pathname.split('/').pop():'t'.repeat(22);
    const item={...result,id,external_urls:{spotify:'https://open.spotify.com/track/'+id},duration_ms:302200,...override};
    if(uri.pathname.startsWith('/v1/tracks/')){
      if(result.name==='Waymaker')item.is_playable=false;
      return Response.json(item);
    }
    searches++;
    assert.equal(uri.pathname,'/v1/search');
    assert.equal(uri.searchParams.get('type'),'track');
    assert.equal(uri.searchParams.get('limit'),'10');
    return Response.json({tracks:{items:[{...item,artists:[{name:'Unrelated artist'}]},item]}});
  });
  for(const [key,name,artists] of [
    ['lost','Waymaker',['SINACH']],
    ['worried-2','In Control - Acoustic',['Hillsong Worship','Ben Fielding']],
    ['hopeful-2','Believe For It - Live',['CeCe Winans']],
    ['financial','Jireh (feat. Chandler Moore & Naomi Raine)',['Elevation Worship','Maverick City Music','Chandler Moore','Naomi Raine']],
    ['lonely','I Am Not Alone - Live',['Kari Jobe Carnes']]
  ]){
    const reading=readings.find(row=>row.key===key);
    result={name,artists:artists.map(name=>({name}))};
    override={}; searches=0;
    const resolved=await resolveMedia(reading,async path=>(await handle(api,path)).body);
    assert.equal(resolved.song,reading.song);
    assert.equal(resolved.artist,reading.artist);
    assert.equal(resolved.durationMs,302200);
    if(key==='lost')assert.equal(searches,1);
    for(override of [{artists:[{name:'Kari Jobe Cover Band'}]},{name:'Wrong title'},{explicit:true},{is_playable:false},
        {restrictions:{reason:'market'}},{external_urls:{spotify:'https://example.invalid/track'}}]){
      assert.equal(await track(reading),null);
    }
  }
});
