import {readFileSync} from 'node:fs'
import path from 'node:path'
import {bibleLicenseRows} from '../../modules/scripture/editions.mjs'
export default function Notice({terms=false}:{terms?:boolean}){
 const raw=readFileSync(path.resolve(process.cwd(),'../web/operations-notices.html'),'utf8')
 const sections=Array.from(raw.matchAll(/<section id="(terms|privacy|ai|providers)">([\s\S]*?)<\/section>/g))
 if(sections.length!==4)throw Error('Missing notice content')
 return <main className="mx-auto max-w-2xl px-6 py-12 text-[16px] leading-7">
  <header className="mb-14 flex justify-between gap-4">
   <a href="/" className="flex items-center gap-2 font-serif text-xl"><img alt="" className="size-8 rounded-lg" src="/icon.png"/>Promises</a>
   <a href={terms?'/privacy':'/terms'} className="text-indigo-700">{terms?'Privacy and data':'Terms'}</a>
  </header>
  <h1 className="font-serif text-3xl">{terms?'Terms and conditions':'Privacy and data use'}</h1>
  <p className="mt-3 mb-8 text-sm text-slate-500">{raw.match(/<small>([^<]+)<\/small>/)?.[1]}</p>
  {sections.filter(([,name])=>(name==='terms')===terms).map(([,name,html])=>
   <section key={name} id={name} className="space-y-5 pb-6 [&_a]:text-indigo-700 [&_a]:underline [&_h2]:font-serif [&_h2]:text-2xl [&_h3]:pt-4 [&_h3]:text-xl"
    dangerouslySetInnerHTML={{__html:html.replace(/^\s*<h2>.*?<\/h2>/,name==='terms'||name==='privacy'?'':'$&')}}/>)}
  {terms?<section id="bible-translations" className="space-y-4 border-t border-slate-200 pt-6 pb-8">
   <h2 className="font-serif text-2xl">Bible translations</h2>
   {bibleLicenseRows.map((row:string|{heading:string},i:number)=>typeof row==='string'?<p key={i} className="break-words">{row.split(/(https:\/\/[^\s]+)/g).map((part,j)=>part.startsWith('https://')?<a key={j} href={part} className="text-indigo-700 underline">{part}</a>:part)}</p>:<h3 key={i} className="font-serif text-xl">{row.heading}</h3>)}
  </section>:<a href="/terms#bible-translations" className="block pb-8 text-indigo-700">Bible translations</a>}
  <a href="/" className="block border-t border-slate-200 pt-6 text-indigo-700">Back to Promises</a>
 </main>
}
