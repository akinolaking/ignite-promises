// Explicit, offline-local promotion gate. Never create a release manifest
// from a queued build, a test APK, guessed bytes, or a claimed certificate.
import {readFile,writeFile,mkdtemp,rm,stat,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validateManifest} from './android-current.mjs';
import {pathToFileURL,fileURLToPath} from 'node:url';

const root=new URL('../',import.meta.url);
const baseline=JSON.parse(await readFile(new URL('releases/android/23.json',root),'utf8'));
export function checkBuild(build,source){
  if(!/^[a-f0-9]{40}$/.test(source)||build?.status!=='FINISHED'||build.platform!=='ANDROID'||
    build.buildProfile!=='artwork-release-apk'||String(build.appBuildVersion)!=='25'||build.appVersion!=='1.0.0'||
    build.gitCommitHash!==source||!(/^[a-f0-9-]{36}$/.test(build.id||''))||
    !/^https:\/\/expo\.dev\/artifacts\/eas\/[a-zA-Z0-9_-]+\.apk$/.test(build.artifacts?.buildUrl||''))throw Error('Not a finished, exact-source production artwork-release-apk Build 25');
  return {url:build.artifacts.buildUrl,expoBuildId:build.id,source};
}
async function verify({metadata,source,sdk,activate=false}){
  const build=JSON.parse(await readFile(metadata,'utf8'));
  const record=checkBuild(build,source);
  const work=await mkdtemp(join(tmpdir(),'promises-apk-25-'));
  try{
    const response=await fetch(record.url,{signal:AbortSignal.timeout(180000)});
    if(!response.ok)throw Error('Expo artifact unavailable');
    const apk=Buffer.from(await response.arrayBuffer()),path=join(work,'25.apk');
    await writeFile(path,apk);
    const sha256=createHash('sha256').update(apk).digest('hex');
    const expected=baseline.certificate.replaceAll(':','').toLowerCase();
    if(sdk.endsWith('.jar')){
      const cert=execFileSync('java',['--class-path',sdk,fileURLToPath(new URL('validation/android/VerifyDistribution.java',root)),path],{encoding:'utf8'}).trim();
      if(cert!==expected)throw Error('Build 25 signing certificate mismatch');
      const badging=JSON.parse(execFileSync('python3',[fileURLToPath(new URL('validation/android/distribution_manifest.py',root)),path],{encoding:'utf8'}));
      if(badging.package!=='com.onenetservers.ignitepromises'||badging.versionCode!==25||badging.versionName!=='1.0.0'||badging.debuggable||!badging.native)
        throw Error('Wrong native package, version or debug binary');
    }else{
      const cert=execFileSync(join(sdk,'apksigner'),['verify','--verbose','--print-certs',path],{encoding:'utf8'});
      const digests=[...cert.matchAll(/Signer #\d+ certificate SHA-256 digest: ([a-f0-9]+)/gi)].map(row=>row[1].toLowerCase());
      if(digests.length!==1||digests[0]!==expected||!/Verified using v(?:2|3|3\.1) scheme .*: true/i.test(cert))
        throw Error('Build 25 signing certificate or APK signature scheme mismatch');
      const badging=execFileSync(join(sdk,'aapt'),['dump','badging',path],{encoding:'utf8'});
      if(!badging.includes("package: name='com.onenetservers.ignitepromises' versionCode='25' versionName='1.0.0'")||
        badging.includes('application-debuggable')||!badging.includes('native-code:'))throw Error('Wrong native package, version or debug binary');
    }
    // Production release config rejects test API and non-live Clerk at build
    // time; exact source/profile checked above. Confirm actual packaged bundle
    // includes the live API and expected navigation (not merely the source).
    execFileSync('python3',['-c',`import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 b=z.read('assets/index.android.bundle')
 for label in ['https://api.mypromises.xyz','Open Today','Explore faith','Reminders','Saved verses','My default Bible','Prayer Board','mood-worried','mood-hopeful','gathering-sunset','room-worship','Finish prayer']:
  if label.encode() not in b: raise SystemExit('Missing production bundle marker: '+label)
 if b'Battle Today' in b: raise SystemExit('Stale heading in release')
 if b'https://ignite-promises-testing.vercel.app' in b and b'https://api.mypromises.xyz' not in b: raise SystemExit('Wrong API marker')
 arts=[n for n in z.namelist() if 'promisesartwork' in n.lower().replace('_','').replace('-','') and n.lower().endswith('.png')]
 if len(arts)<32: raise SystemExit('Bundled PNG artwork inventory incomplete: '+str(len(arts)))
 print('Bundled artwork entries:',len(arts))`,path],{stdio:'inherit'});
    const manifest=validateManifest({...record,versionCode:25,version:'1.0.0',size:apk.length,sha256,certificate:baseline.certificate,
      package:'com.onenetservers.ignitepromises',channel:'production',api:'https://api.mypromises.xyz',profile:'artwork-release-apk',signatureVerified:true},25,baseline);
    if(activate){
      const destination=new URL('releases/android/25.json',root);
      try{const previous=JSON.parse(await readFile(destination,'utf8'));if(previous.sha256!==manifest.sha256||previous.expoBuildId!==manifest.expoBuildId)throw Error('Refusing to replace immutable Build25');}
      catch(error){if(error.code!=='ENOENT')throw error;}
      // Manifest first. Website is switched only by the final pointer rename.
      await writeFile(destination,JSON.stringify(manifest,null,2)+'\n');
      const pending=new URL('releases/android/current.pending.json',root);
      await writeFile(pending,JSON.stringify({versionCode:25})+'\n');
      await rename(pending,new URL('releases/android/current.json',root));
    }
    console.log(JSON.stringify(manifest,null,2));
  }finally{await rm(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [metadata,source,sdk,...extra]=process.argv.slice(2);
  if(!metadata||!source||!sdk||extra.some(v=>v!=='--activate')||extra.length>1)throw Error('Usage: node scripts/prepare-android25.mjs <EAS build:view JSON> <exact source SHA> <Android SDK build-tools directory or trusted apksig.jar> [--activate]');
  await verify({metadata,source,sdk,activate:extra.includes('--activate')});
}
