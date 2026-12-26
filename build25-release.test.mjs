import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {checkBuild} from './scripts/prepare-android25.mjs';
import {publishCurrentAndroid,validateManifest} from './scripts/android-current.mjs';
const sha='a'.repeat(40);
const metadata={id:'b25b5443-fbc9-4d9d-885b-7c826f4bfa11',status:'FINISHED',platform:'ANDROID',buildProfile:'artwork-release-apk',appBuildVersion:'25',appVersion:'1.0.0',gitCommitHash:sha,artifacts:{buildUrl:'https://expo.dev/artifacts/eas/fixture25.apk'}};
const baseline=JSON.parse(await readFile(new URL('releases/android/21.json',import.meta.url)));
const records=Object.fromEntries(await Promise.all([21,22,23].map(async code=>[code,JSON.parse(await readFile(new URL('releases/android/'+code+'.json',import.meta.url)))])));
test('Build 25 production APK exact immutable provenance, excludes unpublished testing-only 24',async t=>{
 assert.equal(checkBuild(metadata,sha).source,sha);
 for(const patch of [{status:'IN_QUEUE'},{appBuildVersion:'24'},{buildProfile:'artwork-device'},{gitCommitHash:'b'.repeat(40)},{platform:'IOS'}])assert.throws(()=>checkBuild({...metadata,...patch},sha));
 const snapshots={};const manifests={};const codes=[21,22,23,25];
 for(const code of codes){snapshots[code]=Buffer.from('distinct fixture '+code);manifests[code]={...(records[code]||{...records[23],versionCode:25,url:metadata.artifacts.buildUrl,expoBuildId:metadata.id,source:sha,profile:'artwork-release-apk'}),size:snapshots[code].length,sha256:createHash('sha256').update(snapshots[code]).digest('hex')}}
 assert.equal(validateManifest(manifests[25],25,baseline).versionCode,25);
 assert.throws(()=>validateManifest({...manifests[25],versionCode:24},24,baseline));
 for(const patch of [{profile:'artwork-device'},{signatureVerified:false},{certificate:'wrong'},{channel:'testing'},{api:'https://ignite-promises-testing.vercel.app'}])assert.throws(()=>validateManifest({...manifests[25],...patch},25,baseline));
 const dir=await mkdtemp(join(tmpdir(),'build25-release-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let pointer=23;
 const options={manifests:async f=>f==='current.json'?{versionCode:pointer}:manifests[parseInt(f)],fetcher:async url=>new Response(snapshots[Number(url.match(/(21|22|23|25)\.apk$/)?.[1])])};
 await publishCurrentAndroid(dir,options);await assert.rejects(readFile(join(dir,'downloads/Promises-1.0.0-25.apk')),/ENOENT/);
 pointer=25;await publishCurrentAndroid(dir,options);
 for(const c of codes)assert.deepEqual(await readFile(join(dir,'downloads/Promises-1.0.0-'+c+'.apk')),snapshots[c]);
 await assert.rejects(readFile(join(dir,'downloads/Promises-1.0.0-24.apk')),/ENOENT/);
 manifests[25].expoBuildId=manifests[23].expoBuildId;await assert.rejects(publishCurrentAndroid(dir,options),/distinct/);
});
