import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

export async function publishCurrentAndroid(out) {
  const {url,sha256,size,versionCode}=JSON.parse(await readFile(new URL('../releases/android/21.json',import.meta.url),'utf8'));
  if(versionCode!==21||!/^https:\/\/expo\.dev\/artifacts\/eas\/[a-zA-Z0-9_-]+\.apk$/.test(url)||!/^[0-9a-f]{64}$/.test(sha256)||!Number.isSafeInteger(size)||size<=0) throw Error('Invalid APK manifest');
  const folder=join(out,'downloads');
  const filename='Promises-1.0.0-21.apk';
  // The Expo artifact can expire. Reuse the verified production copy on later deploys.
  const published='https://mypromises.xyz/downloads/'+filename;
  const sources=[published,url,published,url];
  await mkdir(folder,{recursive:true});
  for(let attempt=0;attempt<sources.length;attempt++){
    try{
      const response=await fetch(sources[attempt],{signal:AbortSignal.timeout(90000)});
      if(!response.ok) throw Error('APK download status '+response.status);
      const apk=Buffer.from(await response.arrayBuffer());
      if(apk.length!==size||createHash('sha256').update(apk).digest('hex')!==sha256) throw Error('Unexpected APK bytes');
      await writeFile(join(folder,filename),apk);
      await writeFile(join(folder,filename+'.sha256'),sha256+'  '+filename+'\n');
      console.log('Verified Android download',filename,size,sha256);
      return;
    }catch(error){if(attempt===sources.length-1) throw error;if(attempt%2===1) await wait(1500)}
  }
}
