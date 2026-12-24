import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { versionedRequest, mobileConfig, sessionCode, webInvite } from './release.mjs';

const { build } = JSON.parse(readFileSync(new URL('./eas.json', import.meta.url)));
const production = {
  channel: build.production.env.EXPO_PUBLIC_BUILD_CHANNEL,
  apiUrl: build.production.env.EXPO_PUBLIC_API_URL,
  publishableKey: 'pk_live_' + btoa('clerk.mypromises.xyz$'),
};

test('only the matching live Clerk frontend and versioned API host can enable production', () => {
  assert.deepEqual(mobileConfig(production), {
    production: true, base: 'https://api.mypromises.xyz', key: production.publishableKey,
  });
  for (const change of [
    { publishableKey: undefined }, { publishableKey: 'pk_test_fake' },
    { publishableKey: 'pk_live_' + btoa('clerk.other.example$') },
    { publishableKey: production.publishableKey + 'invalid' },
    { apiUrl: undefined }, { apiUrl: 'https://mypromises.xyz.other.example' },
    { apiUrl: 'http://mypromises.xyz' }, { apiUrl: 'https://mypromises.xyz/other' },
    { channel: 'testing' }, { channel: undefined },
  ]) assert.deepEqual(mobileConfig({ ...production, ...change }), {});
});

test('testing rejects production connections and missing configuration supplies no key', () => {
  const config = {
    channel: build.testing.env.EXPO_PUBLIC_BUILD_CHANNEL,
    apiUrl: build.testing.env.EXPO_PUBLIC_API_URL,
    publishableKey: 'pk_test_fake',
  };
  assert.deepEqual(mobileConfig(config), {
    base: 'https://ignite-promises-testing.vercel.app', key: 'pk_test_fake', production: false,
  });
  assert.deepEqual(mobileConfig({ ...config, apiUrl: production.apiUrl }), {});
  assert.deepEqual(mobileConfig({ ...config, publishableKey: production.publishableKey }), {});
  assert.equal(mobileConfig({}).key, undefined);
});

test('EAS blocks production builds missing the correct key without printing its value', () => {
  const hook = (profile, key) => spawnSync(process.execPath, ['check-release.mjs'], {
    cwd: new URL('.', import.meta.url), encoding: 'utf8',
    env: {
      EAS_BUILD_PROFILE: profile, ...build[profile].env,
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: key,
    },
  });
  const wrong = hook('production', 'pk_test_wrong_key');
  assert.equal(wrong.status, 1);
  assert.doesNotMatch(wrong.stderr, /pk_test_wrong_key/);
  assert.equal(hook('production', undefined).status, 1);
  assert.equal(hook('production', production.publishableKey).status, 0);
  for (const profile of ['development', 'preview', 'testing']) {
    assert.equal(hook(profile, 'pk_test_valid').status, 0);
  }
});

test('production invites use the Live website, accept pasting, and never include other data', () => {
  const invite = webInvite(true, 'ABC123');
  assert.equal(invite, 'https://live.mypromises.xyz/j/ABC123');
  assert.equal(sessionCode(invite, true), 'ABC123');
  assert.equal(sessionCode('abc-123', false), 'ABC123');
  assert.equal(webInvite(false, 'ABC123'), null);
  assert.equal(webInvite(true, 'ABC123&extra'), null);
  assert.equal(sessionCode(invite, false), '');
  assert.equal(sessionCode(invite + '&extra', true), '');
  assert.equal(sessionCode(invite.replace('mypromises.xyz', 'other.example'), true), '');
});

test('physical-device profile requires credentials, a test backend and a test Clerk key', () => {
  const profile=build.device;
  assert.equal(profile.ios.simulator,false);
  assert.equal(profile.android.buildType,'apk');
  assert.notEqual(profile.android.withoutCredentials,true);
  assert.equal(profile.distribution,'internal');
  assert.equal(build.production.distribution,'store');
  function check(values) {
    return spawnSync(process.execPath,['check-release.mjs'],{cwd:new URL('.',import.meta.url),encoding:'utf8',
      env:{...profile.env,EAS_BUILD_PROFILE:'device',...values}});
  }
  assert.equal(check({}).status,1);
  const testKey={EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_sample'};
  assert.equal(check(testKey).status,0);
  assert.equal(check({...testKey,EXPO_PUBLIC_API_URL:'https://other.example'}).status,1);
  assert.equal(check({...testKey,EXPO_PUBLIC_API_URL:'https://api.mypromises.xyz'}).status,1);
  assert.equal(check({...testKey,EXPO_PUBLIC_BUILD_CHANNEL:'development'}).status,1);
  assert.equal(check({EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:production.publishableKey}).status,1);
});

test('custom Live URLs prefill only the intended room and never import account data', async () => {
  const { inviteCode, publicPage, webRoom }=await import('./release.mjs');
  assert.equal(inviteCode('ignitepromises://live/a3b4c5',true),'A3B4C5');
  assert.equal(inviteCode('https://live.mypromises.xyz/j/A3B4C5',true),'A3B4C5');
  assert.equal(inviteCode('https://live.mypromises.xyz/j/A3B4C5',false),'');
  for (const url of ['ignitepromises://auth-callback','ignitepromises://live/ABC123?token=foo',
    'ignitepromises://live/ABC123/../ABC123','https://evil.example/#live=ABC123','ABC123']) {
    assert.equal(inviteCode(url,true),'');
  }
  assert.equal(webRoom(production.apiUrl,'ABC123'),'https://app.mypromises.xyz/Promises.html#live=ABC123');
  assert.equal(webRoom('https://other.example','ABC123'),null);
  assert.equal(publicPage(production.apiUrl,'/web/operations-notices.html#ai'),'https://app.mypromises.xyz/web/operations-notices.html#ai');
  assert.equal(publicPage(production.apiUrl,'//other.example'),null);
});

test('the journey client permits only known authenticated paths and prevents cursor loops',async()=>{
  const {journeyRequest,journeyPages,visibleHistory}=await import('./journeyPages.mjs');
  for (const path of ['/api/me','/api/me?before=2026-12-14','/api/me?export=1&before=2026-12-14','/api/me?access=1']) {
    assert.equal(journeyRequest(path,'GET'),true);
  }
  for (const path of ['/api/me?before=not-a-day','/api/me?export=1&user=other','/api/media?id=hopeful','/api/me?access=1&export=1','https://example.org']) {
    assert.equal(journeyRequest(path,'GET'),false);
  }
  const history=[{day:'2026-12-14'},{day:'2026-11-15'},{day:'2026-11-14'}];
  assert.deepEqual(visibleHistory(history,false,'2026-12-14'),history.slice(0,2));
  assert.deepEqual(visibleHistory(history,true,'2026-12-14'),history);
  const second={sync:true,adFree:true,history:[history[1]],nextBefore:'2026-11-15'};
  const older=await journeyPages([history[0]],history[0].day,
    async url=>url.endsWith('12-14')?second:{sync:true,adFree:true,history:[history[2]],nextBefore:null},'2026-01-01');
  assert.deepEqual(older,{rows:history,nextBefore:null});
  await assert.rejects(journeyPages([history[0]],history[0].day,async()=>({...second,nextBefore:history[0].day})));
  await assert.rejects(journeyPages([history[0]],history[0].day,async()=>({...second,adFree:false})));
});

test('test links stay on test servers, verified links require explicit user admission',async()=>{
  const {inviteCode,webRoom,sessionInvite}=await import('./release.mjs');
  const link=sessionInvite(build.testing.env.EXPO_PUBLIC_API_URL,'ZYX987');
  assert.notEqual(link,webRoom(build.testing.env.EXPO_PUBLIC_API_URL,'ZYX987'));
  assert.equal(link,'https://ignite-promises-testing.vercel.app/j/ZYX987');
  assert.equal(inviteCode(link,false),'ZYX987');
  assert.equal(inviteCode(link,true),'');
  assert.equal(inviteCode('https://mypromises.xyz/Promises.html#live=ABC123',true),'ABC123');
  assert.equal(inviteCode(link+'?token=a',false),'');
});

test('mobile sends only versioned paths, preserving allowed query values',()=>{
  assert.equal(versionedRequest('/api/me?export=1&before=2026-08-01'),'/v1/me?export=1&before=2026-08-01');
  assert.equal(versionedRequest('/api/media?id=worried&chapter=WEB'),'/v1/media?id=worried&chapter=WEB');
  assert.equal(versionedRequest('/api/billing'),'/v1/billing/checkout');
  for(const bad of ['/api/live/../account','/api/me#token','/api/anything','https://example.com/api/me'])
    assert.throws(()=>versionedRequest(bad));
});

test('Android direct release is signed, production-only, and separate from the Play build',()=>{
  const profile=build['release-apk'];
  assert.equal(profile.extends,'production');
  assert.equal(profile.environment,'production');
  assert.equal(profile.distribution,'internal');
  assert.equal(profile.android.buildType,'apk');
  assert.notEqual(profile.android.withoutCredentials,true);
  assert.equal(profile.developmentClient,undefined);
  assert.deepEqual(profile.env,build.production.env);
  for (const [key,expected] of [[undefined,1],['pk_test_wrong_key',1],[production.publishableKey,0]]) {
    const result=spawnSync(process.execPath,['check-release.mjs'],{cwd:new URL('.',import.meta.url),encoding:'utf8',
      env:{...profile.env,EAS_BUILD_PROFILE:'release-apk',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:key}});
    assert.equal(result.status,expected);
  }
});
