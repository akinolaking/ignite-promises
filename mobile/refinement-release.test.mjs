import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
const build=JSON.parse(readFileSync(new URL('./eas.json',import.meta.url))).build;
const config=JSON.parse(readFileSync(new URL('./app.json',import.meta.url))).expo;
const liveKey='pk_live_'+btoa('clerk.mypromises.xyz$'),testKey='pk_test_fixture';
const run=(profile,changes={})=>spawnSync(process.execPath,['check-release.mjs'],{cwd:new URL('.',import.meta.url),env:{EAS_BUILD_PROFILE:profile,...build[profile].env,...changes},encoding:'utf8'}).status;
test('Build24 candidate requires all prior flags, a testing identity, isolated API and explicit V4',()=>{
 assert.equal(run('refinement-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}),0);
 for(const change of [{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey},{EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'false'},{EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3:'false'},{EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'false'},{EXPO_PUBLIC_API_URL:'https://api.mypromises.xyz'}]){
  assert.notEqual(run('refinement-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,...change}),0);
 }
 assert.notEqual(run('experience-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true'}),0);
});
test('Build24 production profile is fail-closed until separately approved and exact APK config preserves package',()=>{
 assert.notEqual(run('refinement-release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey}),0);
 assert.equal(run('refinement-release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey,PROMISES_BUILD24_RELEASE_APPROVED:'true'}),0);
 assert.notEqual(run('experience-release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey,EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true'}),0);
 const child=spawnSync(process.execPath,['-e','console.log(JSON.stringify(require("./app.config.js")({config:JSON.parse(require("fs").readFileSync("app.json")).expo})))'],{cwd:new URL('.',import.meta.url),env:{...build['refinement-device'].env},encoding:'utf8'});
 assert.equal(child.status,0);const resolved=JSON.parse(child.stdout);
 assert.equal(resolved.android.package,config.android.package);assert.equal(resolved.android.versionCode,24);assert.equal(config.android.versionCode,23);
});
