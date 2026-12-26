import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
const build=JSON.parse(readFileSync(new URL('./eas.json',import.meta.url))).build;
const qa=build['elevation-device'];
const prodKey='pk_live_'+btoa('clerk.mypromises.xyz$');
const testKey='pk_test_fixture';
const invoke=(profile,env={})=>spawnSync(process.execPath,['check-release.mjs'],{
 cwd:new URL('.',import.meta.url),encoding:'utf8',env:{EAS_BUILD_PROFILE:profile,...build[profile].env,...env}
});
test('elevation candidate extends the signed testing profile and requires isolated Clerk/API and all flags',()=>{
 assert.equal(qa.extends,'device');
 assert.equal(qa.env.EXPO_PUBLIC_BUILD_CHANNEL,'testing');
 assert.equal(qa.env.EXPO_PUBLIC_API_URL,build.device.env.EXPO_PUBLIC_API_URL);
 assert.equal(invoke('elevation-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}).status,0);
 assert.equal(invoke('elevation-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey}).status,1);
 assert.equal(invoke('elevation-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,EXPO_PUBLIC_API_URL:build.production.env.EXPO_PUBLIC_API_URL}).status,1);
 assert.equal(invoke('elevation-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'false'}).status,1);
});
test('production cannot opt into elevation flags accidentally; current release remains valid',()=>{
 for (const p of ['production','release-apk']) {
  assert.equal(invoke(p,{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey}).status,0);
  assert.equal(invoke(p,{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey,EXPO_PUBLIC_PROMISES_DASHBOARD_V2:'true'}).status,1);
  assert.equal(invoke(p,{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey,EXPO_PUBLIC_PROMISES_DASHBOARD_V2:'true',PROMISES_ELEVATION_RELEASE_APPROVED:'true'}).status,0);
 }
});

test('isolated Vercel relay candidate requires test identity, all elevation features and explicit reconnect flag',()=>{
 assert.equal(build['elevation-relay-device'].extends,'elevation-device');
 assert.equal(invoke('elevation-relay-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}).status,0);
 assert.equal(invoke('elevation-relay-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'false'}).status,1);
 assert.equal(invoke('elevation-relay-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey}).status,1);
 assert.equal(invoke('release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey,EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'true'}).status,1);
});

test('production elevation APK cannot be built with test identity, missing approval or incomplete flags',()=>{
 const release=build['elevation-release-apk'];
 assert.equal(release.extends,'release-apk');
 assert.equal(release.autoIncrement,false);
 assert.equal(JSON.parse(readFileSync(new URL('../releases/android/22.json',import.meta.url))).versionCode,22);
 assert.equal(invoke('elevation-release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey,PROMISES_ELEVATION_RELEASE_APPROVED:'false'}).status,1);
 const approved={EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:prodKey,PROMISES_ELEVATION_RELEASE_APPROVED:'true'};
 assert.equal(invoke('elevation-release-apk',approved).status,0);
 assert.equal(invoke('elevation-release-apk',{...approved,EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}).status,1);
 assert.equal(invoke('elevation-release-apk',{...approved,EXPO_PUBLIC_PROMISES_VERCEL_RELAY_PRODUCTION:'false'}).status,1);
 assert.equal(invoke('elevation-release-apk',{...approved,EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'false'}).status,1);
});
