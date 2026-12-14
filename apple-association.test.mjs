import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appleAssociation, writeAppleAssociation } from './scripts/apple-association.mjs';

const require = createRequire(import.meta.url);
const appConfig = require('./mobile/app.config.js');
const appID = 'ABC123XYZ9.com.onenetservers.ignitepromises';
const production = {
  VERCEL_ENV: 'production', VERCEL_PROJECT_ID: 'prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk',
  PROMISES_IOS_APP_ID: appID,
};
const testing = {
  ...production, VERCEL_PROJECT_ID: 'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',
  VERCEL_PROJECT_PRODUCTION_URL: 'ignite-promises-testing.vercel.app',
};
const expected = { applinks: { details: [{ appIDs: [appID], components: [{ '/': '/j/??????' }] }] } };

test('the association is limited to Promises invitation paths and registered deployments', () => {
  assert.deepEqual(appleAssociation(production), expected);
  assert.deepEqual(appleAssociation(testing), expected);
  for (const env of [
    {}, { ...production, VERCEL_ENV: 'preview' }, { ...production, VERCEL_PROJECT_ID: 'unrelated' },
    { ...testing, VERCEL_PROJECT_PRODUCTION_URL: 'unrelated.example.com' },
    { ...production, PROMISES_IOS_APP_ID: undefined },
  ]) {
    assert.deepEqual(appleAssociation(env), { applinks: { details: [] } });
  }
  assert.throws(() => appleAssociation({ ...production, PROMISES_IOS_APP_ID: 'ABC123XYZ9.com.other.app' }));
});

test('the AASA file is JSON at the exact no-extension route', async () => {
  const out = await mkdtemp(join(tmpdir(), 'promises-aasa-'));
  try {
    await mkdir(join(out, '.well-known'));
    await writeAppleAssociation(out, production);
    assert.deepEqual(JSON.parse(await readFile(join(out, '.well-known', 'apple-app-site-association'))), expected);
    const vercel = JSON.parse(await readFile(new URL('./vercel.json', import.meta.url)));
    assert.deepEqual(vercel.headers.find(row => row.source === '/.well-known/apple-app-site-association').headers,
      [{ key: 'Content-Type', value: 'application/json' }]);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test('native link entitlements select the same environment on iOS and Android', () => {
  const config = { ios: { bundleIdentifier: 'com.onenetservers.ignitepromises' }, android: {} };
  for (const [channel, host] of [
    ['production', 'live.mypromises.xyz'], ['testing', 'ignite-promises-testing.vercel.app'],
  ]) {
    const previous = process.env.EXPO_PUBLIC_BUILD_CHANNEL;
    try {
      process.env.EXPO_PUBLIC_BUILD_CHANNEL = channel;
      const next = appConfig({ config });
      assert.deepEqual(next.ios.associatedDomains, ['applinks:' + host]);
      assert.equal(next.ios.bundleIdentifier, config.ios.bundleIdentifier);
      assert.equal(next.android.intentFilters[0].data[0].host, host);
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_BUILD_CHANNEL;
      else process.env.EXPO_PUBLIC_BUILD_CHANNEL = previous;
    }
  }
});
