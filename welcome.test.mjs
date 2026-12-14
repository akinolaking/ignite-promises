import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { welcomeJourney } from './web/welcome/index.mjs';
import { readerUrl,translations,readings } from './modules/recommendations/index.mjs';
test('reduced-motion welcome supports navigation, skip and persistent completion',t=>{
 const {window}=new JSDOM('<main></main>',{url:'https://example.org'});
 window.matchMedia=()=>({matches:true});
 Object.assign(globalThis,{window,document:window.document});
 const app=document.querySelector('main');let started=false;
 const exit=welcomeJourney({app,art:()=>'',brand:'Promises',today(){started=true;}});
 t.after(()=>{exit();window.close();delete globalThis.window;delete globalThis.document});
 const go=x=>app.querySelector('[data-intro='+x+']').click();
 go('next');assert.match(app.textContent,/Find a prayer/);go('back');assert.match(app.textContent,/moment with God/);
 go('next');go('next');go('next');assert.ok(started);assert.equal(window.localStorage.getItem('promises.intro'),'1');
});
test('translation links retain the verse and do not substitute unsupported editions',()=>{
 for(const passage of readings)for(const edition of translations){
  const url=readerUrl(passage,edition);
  if(edition==='TPT'&&passage.chapter.startsWith('ISA.'))assert.equal(url,null);
  else assert.ok(url.endsWith('/'+passage.chapter+'.'+passage.ref.split(':')[1]+'.'+edition));
 }
 assert.equal(readerUrl(readings[0],'__proto__'),null);
});
