import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { mobileConfig, sessionCode, webInvite } from './release.mjs';

const { build } = JSON.parse(readFileSync(new URL('./eas.json', import.meta.url)));
const production = {
  channel: build.production.env.EXPO_PUBLIC_BUILD_CHANNEL,
  apiUrl: build.production.env.EXPO_PUBLIC_API_URL,
  publishableKey: 'pk_live_' + btoa('clerk.mypromises.xyz$'),
};

test('only the matching live Clerk frontend and apex API can enable production', () => {
  assert.deepEqual(mobileConfig(production), {
    production: true, base: 'https://mypromises.xyz', key: production.publishableKey,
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

test('testing stays on the test backend and development still permits guest mode', () => {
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

test('production invites use the web fragment, accept pasting, and never include other data', () => {
  const invite = webInvite(true, 'ABC123');
  assert.equal(invite, 'https://mypromises.xyz/Promises.html#live=ABC123');
  assert.equal(sessionCode(invite, true), 'ABC123');
  assert.equal(sessionCode('abc-123', false), 'ABC123');
  assert.equal(webInvite(false, 'ABC123'), null);
  assert.equal(webInvite(true, 'ABC123&extra'), null);
  assert.equal(sessionCode(invite, false), '');
  assert.equal(sessionCode(invite + '&extra', true), '');
  assert.equal(sessionCode(invite.replace('mypromises.xyz', 'other.example'), true), '');
});
