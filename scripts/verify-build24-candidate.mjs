// Verify only the signed internal/isolated candidate. Never activate website manifests.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=new URL('../',import.meta.url);
const [metadata,source,apksig,output]=process.argv.slice(2);
if(!metadata||!apksig||!output||!/^[a-f0-9]{40}$/.test(source||''))throw Error('Usage: verify-build24-candidate.mjs <Expo JSON> <exact Git SHA> <trusted apksig.jar> <private output directory>');
const b=JSON.parse(await readFile(metadata,'utf8'));
if(b.status!=='FINISHED'||b.platform!=='ANDROID'||b.buildProfile!=='refinement-device'||b.gitCommitHash!==source||
   String(b.appBuildVersion)!=='24'||b.appVersion!=='1.0.0'||!/^https:\/\/expo\.dev\/artifacts\/eas\/[A-Za-z0-9_-]+\.apk$/.test(b.artifacts?.buildUrl||''))throw Error('Unexpected candidate build metadata');
const baseline=JSON.parse(await readFile(new URL('releases/android/23.json',root),'utf8'));
await mkdir(output,{recursive:true,mode:0o700});
const path=join(output,'Promises-1.0.0-24-testing.apk');
const response=await fetch(b.artifacts.buildUrl,{signal:AbortSignal.timeout(180000)});
if(!response.ok)throw Error('Candidate artifact not available');
const bytes=Buffer.from(await response.arrayBuffer());await writeFile(path,bytes,{mode:0o600});
const signer=execFileSync('java',['--class-path',apksig,fileURLToPath(new URL('validation/android/VerifyDistribution.java',root)),path],{encoding:'utf8'}).trim();
if(signer!==baseline.certificate.replaceAll(':','').toLowerCase())throw Error('Candidate signer does not match Build23');
const manifest=JSON.parse(execFileSync('python3',[fileURLToPath(new URL('validation/android/distribution_manifest.py',root)),path],{encoding:'utf8'}));
if(manifest.package!=='com.onenetservers.ignitepromises'||manifest.versionCode!==24||manifest.versionName!=='1.0.0'||manifest.debuggable||!manifest.native)throw Error('Wrong package/version or debug binary');
execFileSync('python3',['-c',`import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 b=z.read('assets/index.android.bundle')
 for label in ['https://ignite-promises-testing.vercel.app','Finish prayer','Prayer options','My default Bible','Prayer support','Journey highlights']:
  if label.encode() not in b: raise SystemExit('Missing candidate bundle marker: '+label)
`,path],{stdio:'inherit'});
const result={status:'verified-testing-only',expoBuildId:b.id,source,profile:b.buildProfile,versionCode:24,versionName:'1.0.0',package:manifest.package,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),signer,actualManifest:manifest,artifactURL:b.artifacts.buildUrl,signatureVerified:true,websiteActivated:false};
await writeFile(join(output,'candidate-verification.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify(result,null,2));
