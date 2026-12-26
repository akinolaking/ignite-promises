import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const release = new URL('../releases/android/', import.meta.url);
const load=async file=>JSON.parse(await readFile(new URL(file,release),'utf8'));
export function validateManifest(manifest,code,baseline){
  const {url,sha256,size,versionCode,version,certificate,expoBuildId,source}=manifest;
  if(![21,22,23,25].includes(code)||versionCode!==code||version!=='1.0.0'||!/^https:\/\/expo\.dev\/artifacts\/eas\/[a-zA-Z0-9_-]+\.apk$/.test(url)||!/^[0-9a-f]{64}$/.test(sha256)||!Number.isSafeInteger(size)||size<=0||size>1024*1024*1024
    ||certificate!==baseline.certificate||!/^[a-f0-9-]{36}$/.test(expoBuildId)||!/^[a-f0-9]{40}$/.test(source))throw Error('Invalid APK manifest');
  if(code>=22&&(manifest.package!=='com.onenetservers.ignitepromises'||manifest.channel!=='production'||manifest.api!=='https://api.mypromises.xyz'||
    manifest.profile!==(code===25?'artwork-release-apk':code===23?'experience-release-apk':'elevation-release-apk')||manifest.signatureVerified!==true||sha256===baseline.sha256||expoBuildId===baseline.expoBuildId))throw Error('Unverified Android release manifest');
  return manifest;
}
export async function publishCurrentAndroid(out,{fetcher=fetch,manifests=load}={}) {
  const baseline=await manifests('21.json');
  const {versionCode:current}=await manifests('current.json');
  if(![21,22,23,25].includes(current))throw Error('Unsupported Android release pointer');
  const codes=[21,22,23,25].filter(code=>code<=current);
  // Validate all required manifests before writing any new release bytes.
  const releases=await Promise.all(codes.map(async code=>validateManifest(await manifests(code+'.json'),code,baseline)));
  if(new Set(releases.map(release=>release.sha256)).size!==releases.length||new Set(releases.map(release=>release.expoBuildId)).size!==releases.length)throw Error('Release artifacts must be distinct');
  const folder=join(out,'downloads');
  await mkdir(folder,{recursive:true});
  for(const {url,sha256,size,versionCode} of releases){
    const filename='Promises-1.0.0-'+versionCode+'.apk';
    const published='https://mypromises.xyz/downloads/'+filename;
    const sources=[published,url,published,url];
    for(let attempt=0;attempt<sources.length;attempt++){
      try{
        const response=await fetcher(sources[attempt],{signal:AbortSignal.timeout(90000)});
        if(!response.ok)throw Error('APK download status '+response.status);
        const apk=Buffer.from(await response.arrayBuffer());
        if(apk.length!==size||createHash('sha256').update(apk).digest('hex')!==sha256)throw Error('Unexpected APK bytes');
        await writeFile(join(folder,filename),apk);
        await writeFile(join(folder,filename+'.sha256'),sha256+'  '+filename+'\n');
        console.log('Verified Android download',filename,size,sha256);
        break;
      }catch(error){if(attempt===sources.length-1)throw error;if(attempt%2===1)await wait(1500)}
    }
  }
}
