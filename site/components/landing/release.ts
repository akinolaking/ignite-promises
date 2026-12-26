import {readFileSync} from 'node:fs';
import path from 'node:path';
import pointer from '../../../releases/android/current.json';

export const androidBuild=pointer.versionCode;
export const androidDownload='/downloads/Promises-1.0.0-'+androidBuild+'.apk';
const manifest=JSON.parse(readFileSync(path.resolve(process.cwd(),'../releases/android',androidBuild+'.json'),'utf8')) as {versionCode:number;version:string;size:number;sha256:string};
if(manifest.versionCode!==androidBuild||!manifest.sha256||!Number.isFinite(manifest.size))throw Error('Android release metadata does not match pointer');
export const androidVersion=manifest.version;
export const androidSize=Math.round(manifest.size/1000/1000)+' MB';
export const androidSha=manifest.sha256;
export const previousBuilds=[23,22,21,18].filter(n=>n<androidBuild);
export function secureLink(raw: string|undefined){
  if(!raw)return undefined;
  try{const u=new URL(raw);if(u.protocol==='https:'&&!u.username&&!u.password)return u.href;}catch{}
}
export const iosDownload=secureLink(process.env.NEXT_PUBLIC_IOS_URL);
