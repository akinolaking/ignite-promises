import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
assert.equal(JSON.parse(readFileSync(new URL('./app.json',import.meta.url))).expo.android.versionCode,23);
const build=JSON.parse(readFileSync(new URL('./eas.json',import.meta.url))).build;
const liveKey='pk_live_'+btoa('clerk.mypromises.xyz$'),testKey='pk_test_fixture';
const run=(profile,changes={})=>spawnSync(process.execPath,['check-release.mjs'],{cwd:new URL('.',import.meta.url),env:{EAS_BUILD_PROFILE:profile,...build[profile].env,...changes},encoding:'utf8'}).status;
test('Build23 testing profile requires isolated identity, flags and exact API',()=>{
 assert.equal(run('experience-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}),0);
 assert.notEqual(run('experience-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey}),0);
 assert.notEqual(run('experience-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3:'false'}),0);
});
test('Build23 release requires separate approval after staging, all flags and production credentials',()=>{
 const env={EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey};
 assert.notEqual(run('experience-release-apk',{...env,PROMISES_BUILD23_RELEASE_APPROVED:'false'}),0);
 const approved={...env,PROMISES_BUILD23_RELEASE_APPROVED:'true'};
 assert.equal(run('experience-release-apk',approved),0);
 assert.notEqual(run('experience-release-apk',{...approved,EXPO_PUBLIC_PROMISES_TODAY_V2:'false'}),0);
 assert.notEqual(run('experience-release-apk',{...approved,EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}),0);
 assert.notEqual(run('elevation-release-apk',{...approved,EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true'}),0);
});
