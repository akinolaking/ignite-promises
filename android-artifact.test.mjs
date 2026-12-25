import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,X509Certificate} from 'node:crypto';
const artifacts=[[19,"https://expo.dev/artifacts/eas/M5PhzscsS81Klu3OLVKzxK7sXB7VsidCgbLI92Wx9bg.apk"],[19,"https://expo.dev/artifacts/eas/SlFyyxZjWX2QBN6zNIuDORtOmA-TkudjFBvNpF7n6TQ.apk"]];
test('signed direct APKs match the application, release flags and signing identity',{skip:!process.env.GITHUB_ACTIONS},t=>{
 const root=join(process.env.ANDROID_HOME,'build-tools');
 const sdk=join(root,readdirSync(root).filter(n=>/^\d+\.\d+\.\d+$/.test(n)).sort((a,b)=>parseInt(b)-parseInt(a))[0]);
 const dir=mkdtempSync(join(tmpdir(),'promises-apk-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let previous;
 for(const [version,url] of artifacts){
  const file=join(dir,'download.apk');
  execFileSync('curl',['--fail','-sS','-L','--proto','=https','--max-time','120','--retry','2','-o',file,url]);
  const sig=execFileSync(join(sdk,'apksigner'),['verify','--print-certs','--print-certs-pem',file],{encoding:'utf8'});
  console.log('APKCHECK digests',sig.split('\n').filter(line=>/SHA-256 digest/.test(line)).join(' '));
  const cert=sig.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/)?.[0];
  const key=cert?new X509Certificate(cert).fingerprint256:sig.match(/certificate SHA-256 digest:\s*([a-f0-9:]{64,95})/i)?.[1];
  const meta=execFileSync(join(sdk,'aapt'),['dump','badging',file],{encoding:'utf8'});
  const bytes=readFileSync(file);
  const digest=createHash('sha256').update(bytes).digest('hex');
  console.log('APKCHECK',version,bytes.length,digest,key,meta.split('\n')[0]);
  assert.match(meta,/package: name='com\.onenetservers\.ignitepromises'/);
  assert.ok(meta.includes("versionCode='"+version+"'"));
  assert.doesNotMatch(meta,/application-debuggable/);
  assert.ok(key);
  if(previous)assert.equal(key,previous);
  previous=key;
 }
});
