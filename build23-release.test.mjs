import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {checkBuild} from './scripts/prepare-android23.mjs';
import {publishCurrentAndroid,validateManifest} from './scripts/android-current.mjs';
import {build23MigrationEligible,migrate} from './scripts/preview-db.mjs';
const sha='b'.repeat(40);
const metadata={id:'e23f5443-fbc9-4d9d-885b-7c826f4bfa11',status:'FINISHED',platform:'ANDROID',buildProfile:'experience-release-apk',appBuildVersion:'23',appVersion:'1.0.0',gitCommitHash:sha,artifacts:{buildUrl:'https://expo.dev/artifacts/eas/fixture23.apk'}};
const base=JSON.parse(await readFile(new URL('releases/android/21.json',import.meta.url)));
const fixture22=JSON.parse(await readFile(new URL('releases/android/22.json',import.meta.url)));
test('Build23 exact source, signature, profile and immutable publication',async t=>{
 assert.equal(checkBuild(metadata,sha).source,sha);
 for(const patch of [{status:'IN_QUEUE'},{appBuildVersion:'22'},{buildProfile:'elevation-release-apk'},{gitCommitHash:'a'.repeat(40)},{platform:'IOS'}])assert.throws(()=>checkBuild({...metadata,...patch},sha));
 const parts=Object.fromEntries([21,22,23].map(code=>[code,Buffer.from('fixture '+code)]));
 const manifests=Object.fromEntries([21,22,23].map(code=>{const old=code===21?base:code===22?fixture22:{...fixture22,versionCode:23,url:metadata.artifacts.buildUrl,expoBuildId:metadata.id,source:sha,profile:'experience-release-apk'};return [code,{...old,size:parts[code].length,sha256:createHash('sha256').update(parts[code]).digest('hex')}]}));
 assert.equal(validateManifest(manifests[23],23,base).versionCode,23);
 for(const patch of [{profile:'elevation-release-apk'},{signatureVerified:false},{certificate:'wrong'},{channel:'testing'}])assert.throws(()=>validateManifest({...manifests[23],...patch},23,base));
 const dir=await mkdtemp(join(tmpdir(),'build23-release-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let current=22;
 const options={manifests:async file=>file==='current.json'?{versionCode:current}:manifests[parseInt(file)],fetcher:async url=>new Response(parts[Number(url.match(/(21|22|23)\.apk$/)?.[1])])};
 await publishCurrentAndroid(dir,options);
 await assert.rejects(readFile(join(dir,'downloads/Promises-1.0.0-23.apk')),/ENOENT/);
 current=23;await publishCurrentAndroid(dir,options);
 for(const c of [21,22,23])assert.deepEqual(await readFile(join(dir,'downloads/Promises-1.0.0-'+c+'.apk')),parts[c]);
 // Test release ID/byte reuse even with otherwise valid manifests.
 manifests[23].expoBuildId=manifests[22].expoBuildId;
 await assert.rejects(publishCurrentAndroid(dir,options),/distinct/);
});
test('Build23 migration limited to exact test project and branch',async()=>{
 const e={VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',VERCEL_GIT_COMMIT_REF:'feature/promises-build23-20261226',VERCEL_ENV:'production',PROMISES_BUILD23_STAGE:'true'};
 assert.ok(build23MigrationEligible(e));
 for(const patch of [{PROMISES_BUILD23_STAGE:'false'},{VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk'},{VERCEL_PROJECT_PRODUCTION_URL:'mypromises.xyz'},{VERCEL_ENV:'preview'}])assert.ok(!build23MigrationEligible({...e,...patch}));
 await assert.rejects(migrate(e),/Verify sandbox identity binding/);
 await assert.rejects(migrate({...e,CLERK_SECRET_KEY:'sk_test_fixture',CLERK_PUBLISHABLE_KEY:'pk_test_fixture'}),/Verify branch preview database binding/);
});
