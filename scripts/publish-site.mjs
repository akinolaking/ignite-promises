import {publishCurrentAndroid} from "./android-current.mjs"
import {publishAndroid} from "./android-release.mjs"
import {cp,mkdir,readFile,rename,rm,writeFile,readdir} from 'node:fs/promises'
import {publishContracts} from './contracts.mjs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
const root=fileURLToPath(new URL('../',import.meta.url))
const out=join(root,'public')
const source=join(root,'site','out')
const pages={index:'Website',cockpit:'Cockpit',console:'Console',join:'Invite'}
const files=await readdir(source)
for(const page of [...Object.keys(pages),'privacy','terms','ministry','contributor','about','help','download','accessibility','safeguarding','bible-licensing'])if(!files.includes(page+'.html'))throw Error('Missing page '+page)
await rm(out,{recursive:true,force:true})
await cp(source,out,{recursive:true})
// An index.txt here takes precedence over the host-specific HTML rewrites on Vercel.
await rm(join(out,'index.txt'),{force:true})
for(const [slug,name] of Object.entries(pages))await rename(join(out,slug+'.html'),join(out,name+'.html'))
await mkdir(join(out,'web'),{recursive:true})
await cp(join(root,'web/operations-notices.html'),join(out,'web/operations-notices.html'))
for(const file of ['icon.png','brand.svg','sw.js'])await cp(join(root,'site/public',file),join(out,file))
await publishContracts(root,out)
await publishAndroid(out,process.env.PROMISES_ANDROID_BASE)
await publishCurrentAndroid(out)
for(const file of await readdir(out,{recursive:true})){
 if(/(?:^|\/)(?:Promises\.html|Landing\.html|Auth\.html|engine\.mjs|app\.mjs|.*\.map|\.env.*)$/.test(file))throw Error('Unexpected published file '+file)
}
const art=await readdir(join(out,'artwork'));if(art.filter(f=>f.endsWith('.webp')).length!==76)throw Error('Approved artwork export incomplete');
console.log('Published six-fold landing, supporting and legal pages, live invitations, Cockpit, Console, contributor, Minister inbox and 76 approved artwork files')
