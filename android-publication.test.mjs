import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {publishCurrentAndroid,validateManifest} from './scripts/android-current.mjs';
import {checkBuild} from './scripts/prepare-android22.mjs';
const baseline=JSON.parse(await readFile(new URL('./releases/android/21.json',import.meta.url),'utf8'));
const source='a'.repeat(40);
const metadata={id:'e23f5443-fbc9-4d9d-885b-7c826f4bfa11',status:'FINISHED',platform:'ANDROID',buildProfile:'elevation-release-apk',appBuildVersion:'22',appVersion:'1.0.0',gitCommitHash:source,
 artifacts:{buildUrl:'https://expo.dev/artifacts/eas/test-artifact.apk'}};
test('Build22 approval requires finished exact-source approved production signed APK profile',()=>{
 assert.equal(checkBuild(metadata,source).source,source);
 for(const patch of [{status:'IN_QUEUE'},{buildProfile:'elevation-device'},{buildProfile:'release-apk'},{gitCommitHash:'b'.repeat(40)},{appBuildVersion:'21'},{platform:'IOS'},{appVersion:'1.1.0'}])assert.throws(()=>checkBuild({...metadata,...patch},source));
});
const fake=(body,details={})=>({...baseline,size:body.length,sha256:createHash('sha256').update(body).digest('hex'),...details});
const bytes21=Buffer.from('synthetic previous bytes'),bytes22=Buffer.from('synthetic candidate bytes');
const old=fake(bytes21),next=fake(bytes22,{versionCode:22,url:metadata.artifacts.buildUrl,expoBuildId:metadata.id,source,
 package:'com.onenetservers.ignitepromises',profile:'elevation-release-apk',api:'https://api.mypromises.xyz',channel:'production',signatureVerified:true});
test('unapproved or wrong signer or same bytes never qualify as a Build22 manifest',()=>{
 assert.equal(validateManifest(next,22,old).versionCode,22);
 for(const patch of [{channel:'testing'},{signatureVerified:false},{certificate:'incorrect'},{sha256:old.sha256},{expoBuildId:old.expoBuildId},{profile:'device'}])assert.throws(()=>validateManifest({...next,...patch},22,old));
});
test('publisher preserves old Build21, only adds Build22 when explicitly switched, and checks artifact bytes',async t=>{
 const out=await mkdtemp(join(tmpdir(),'android-release-test-'));t.after(()=>rm(out,{recursive:true,force:true}));
 let current=21;
 const manifests=async name=>name==='current.json'?{versionCode:current}:name==='21.json'?old:next;
 const fetcher=async url=>new Response(url.includes('21.apk')?bytes21:bytes22);
 await publishCurrentAndroid(out,{fetcher,manifests});
 await assert.rejects(readFile(join(out,'downloads','Promises-1.0.0-22.apk')),/ENOENT/);
 current=22;
 await publishCurrentAndroid(out,{fetcher,manifests});
 assert.deepEqual(await readFile(join(out,'downloads','Promises-1.0.0-21.apk')),bytes21);
 assert.deepEqual(await readFile(join(out,'downloads','Promises-1.0.0-22.apk')),bytes22);
 assert.match(await readFile(join(out,'downloads','Promises-1.0.0-22.apk.sha256'),'utf8'),new RegExp(next.sha256));
});
