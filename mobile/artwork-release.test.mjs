import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
const build=JSON.parse(readFileSync(new URL('./eas.json',import.meta.url))).build;
const liveKey='pk_live_'+btoa('clerk.mypromises.xyz$'),testKey='pk_test_fixture';
const run=(profile,changes={})=>spawnSync(process.execPath,['check-release.mjs'],{cwd:new URL('.',import.meta.url),env:{EAS_BUILD_PROFILE:profile,...build[profile].env,...changes},encoding:'utf8'}).status;
test('Build25 artwork device and production gates preserve original signer path and isolates',()=>{
 assert.equal(run('artwork-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey}),0);
 assert.equal(run('artwork-release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey}),0);
 for(const patch of [{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey},{PROMISES_BUILD25_RELEASE_APPROVED:'false'},{PROMISES_BUILD24_RELEASE_APPROVED:'false'},{EXPO_PUBLIC_PROMISES_ARTWORK_V5:'false'},{EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'false'},{EXPO_PUBLIC_PROMISES_FAITH_V3:'false'},{EXPO_PUBLIC_PROMISES_VERCEL_RELAY_PRODUCTION:'false'},{EXPO_PUBLIC_API_URL:'https://ignite-promises-testing.vercel.app'}]) assert.notEqual(run('artwork-release-apk',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:liveKey,...patch}),0);
 assert.notEqual(run('refinement-device',{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:testKey,EXPO_PUBLIC_PROMISES_ARTWORK_V5:'true'}),0);
 const child=spawnSync(process.execPath,['-e','console.log(JSON.stringify(require("./app.config.js")({config:JSON.parse(require("fs").readFileSync("app.json")).expo})))'],{cwd:new URL('.',import.meta.url),env:{...build['artwork-release-apk'].env},encoding:'utf8'});
 assert.equal(child.status,0);const resolved=JSON.parse(child.stdout);
 assert.equal(resolved.android.package,'com.onenetservers.ignitepromises');assert.equal(resolved.android.versionCode,25);
 assert.equal(resolved.android.intentFilters[0].data[0].host,'live.mypromises.xyz');
});
