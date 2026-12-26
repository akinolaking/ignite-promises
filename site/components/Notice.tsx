import {readFileSync} from 'node:fs';
import path from 'node:path';
import BibleLicenses from './BibleLicenses';
import PublicPage from './landing/PublicPage';

export default function Notice({terms=false}:{terms?:boolean}){
 const raw=readFileSync(path.resolve(process.cwd(),'../web/operations-notices.html'),'utf8');
 const sections=Array.from(raw.matchAll(/<section id="(terms|privacy|ai|providers)">([\s\S]*?)<\/section>/g));
 if(sections.length!==4)throw Error('Missing notice content');
 return <PublicPage kicker="Legal information" title={terms?'Terms and conditions':'Privacy and data use'}>
  <p className="notice-version">{raw.match(/<small>([^<]+)<\/small>/)?.[1]}</p>
  <p><a href={terms?'/privacy':'/terms'}>{terms?'Privacy and data':'Terms and conditions'}</a> · <a href="/bible-licensing">Bible licensing</a> · <a href="/safeguarding">Safeguarding</a></p>
  {sections.filter(([,name])=>(name==='terms')===terms).map(([,name,html])=>
   <section key={name} id={name} dangerouslySetInnerHTML={{__html:html.replace(/^\s*<h2>.*?<\/h2>/,name==='terms'||name==='privacy'?'':'$&')}}/>)}
  {terms?<BibleLicenses/>:<p><a href="/terms#bible-translations">Bible translations</a></p>}
  <p><a href="/">Back to Promises</a></p>
 </PublicPage>
}
