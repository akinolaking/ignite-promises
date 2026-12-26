import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {mountMinistry} from './web/operations-ministry.mjs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('published minister inbox has an explicit environment-local route and mandatory StaffVerification',()=>{
 const vercel=JSON.parse(read('./vercel.json'));
 assert.deepEqual(vercel.rewrites.find(rule=>rule.source==='/ministry'),{source:'/ministry',destination:'/ministry.html'});
 for(const route of ['/ministry','/ministry.html']){
  const headers=vercel.headers.find(rule=>rule.source===route).headers;
  assert.ok(headers.some(h=>h.key==='Cache-Control'&&h.value.includes('no-store')));
  assert.ok(headers.some(h=>h.key==='X-Robots-Tag'&&h.value.includes('noindex')));
 }
 assert.match(read('./scripts/publish-site.mjs'),/'ministry'/);
 const client=read('./site/app/ministry/Ministry.tsx');
 assert.match(client,/<StaffAccess area="ministry">/);
 assert.match(client,/request\(path,method,body,owner.signal\)/);
 assert.match(client,/assignedOnly:true/);
 assert.match(read('./site/components/StaffAccess.tsx'),/area==='console'\?children\(ctx\):<StaffVerification/);
 assert.match(read('./site/app/cockpit/Cockpit.tsx'),/href="\/ministry">Open minister inbox/);
 assert.match(read('./site/app/console/page.tsx'),/!active&&<a href="\/ministry"/);
});
function fixture(t){
 const dom=new JSDOM('<!doctype html><div id="ministry"></div>',{pretendToBeVisual:true,url:'https://example.invalid/ministry'});
 const old=Object.fromEntries(['window','document','confirm'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,confirm:()=>true});
 dom.window.confirm=()=>true;
 const root=document.getElementById('ministry');
 let instance;
 t.after(()=>{
  instance?.dispose();dom.window.close();
  for(const [key,descriptor] of Object.entries(old)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
 });
 const mount=(api,artwork=false)=>instance=mountMinistry({api,account:{userId:'user_MockMinister'},root,autoLoad:true,assignedOnly:true,artwork});
 const settle=async()=>{for(let i=0;i<30&&root.hasAttribute('aria-busy');i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(!root.hasAttribute('aria-busy'),'pending inbox request');};
 const click=async(label,parent=root)=>{const b=[...parent.querySelectorAll('button')].find(x=>x.textContent===label);assert.ok(b,'Missing '+label);assert.equal(b.disabled,false,label);b.click();await settle();};
 return {dom,root,mount,settle,click};
}
const id='10000001-0000-4000-8000-000000000001',other='20000002-0000-4000-8000-000000000002',last='30000003-0000-4000-8000-000000000003',inv='40000004-0000-4000-8000-000000000004';
test('actual restored web workspace accepts invite, reveals only accepted case, sends explicit reply and returns/escalates/closes scoped IDs',async t=>{
 const app=fixture(t),calls=[],mutations=[];
 let invited=true,denied=false,cases=[
  {id,status:'open',message:'SYNTHETIC PRIVATE REQUEST',createdAt:'2026-12-26T09:00:00Z'},
  {id:other,status:'open',message:'DO NOT SHOW OTHER REQUEST',createdAt:'2026-12-26T09:00:00Z'},
  {id:last,status:'open',message:'DO NOT SHOW LAST REQUEST',createdAt:'2026-12-26T09:00:00Z'}],resources=[];
 const api=async(path,method='GET',command)=>{
  assert.equal(path,'/api/ministry');calls.push(method);
  if(denied)throw Object.assign(Error('denied'),{status:403});
  if(method==='GET')return invited?{invitation:{id:inv,name:'Fixture Minister',ministry:'Fixture church',expires:'2027-01-01T00:00:00Z',days:30}}:{cases,resources};
  mutations.push(command);
  if(command.action==='acceptInvite'){assert.deepEqual(command,{action:'acceptInvite',id:inv,induction:true});invited=false;return {saved:true};}
  const row=cases.find(r=>r.id===command.id);
  if(command.action==='accept'){assert.equal(row.status,'open');row.status='accepted';return {saved:true};}
  if(command.action==='reply'){assert.equal(row.status,'accepted');row.status='responded';return {saved:true};}
  if(command.action==='close'||command.action==='returnCase'){cases=cases.filter(r=>r!==row);return {saved:true};}
  if(command.action==='escalate'){assert.ok(row);return {saved:true};}
  if(command.action==='submitResource'){resources=[{title:command.title,status:'pending'}];return {saved:true};}
  throw Error('Unexpected action '+command.action);
 };
 const handle=app.mount(api);await app.settle();
 assert.match(app.root.textContent,/Ministry invitation/);
 const accept=[...app.root.querySelectorAll('button')].find(b=>b.textContent==='Accept invitation');
 assert.equal(accept.disabled,true);assert.deepEqual(mutations,[]);
 const checked=app.root.querySelector('input[type=checkbox]');checked.checked=true;
 checked.dispatchEvent(new app.dom.window.Event('change'));await app.click('Accept invitation');
 const card=key=>[...app.root.querySelectorAll('article')].find(a=>a.textContent.includes(key.slice(0,8)));
 assert.doesNotMatch(app.root.textContent,/SYNTHETIC PRIVATE|DO NOT SHOW/);
 await app.click('Accept request',card(id));assert.match(card(id).textContent,/SYNTHETIC PRIVATE REQUEST/);
 assert.doesNotMatch(app.root.textContent,/DO NOT SHOW/);assert.equal(handle.hasDraft(),false);
 card(id).querySelector('textarea').value='Synthetic reply';
 assert.equal(handle.hasDraft(),true);assert.equal(mutations.filter(x=>x.action==='reply').length,0);
 await app.click('Send reply',card(id));assert.deepEqual(mutations.find(x=>x.action==='reply'),{action:'reply',id,reply:'Synthetic reply'});
 await app.click('Close request',card(id));assert.equal(card(id),undefined);
 await app.click('Alert safeguarding',card(other));await app.click('Return request',card(other));
 assert.deepEqual(mutations.find(x=>x.action==='escalate'),{action:'escalate',id:other});
 assert.deepEqual(mutations.find(x=>x.action==='returnCase'),{action:'returnCase',id:other});
 const form=app.root.querySelector('form');form.querySelector('input').value='Fixture resource';form.querySelector('textarea').value='A private draft for review.';
 form.dispatchEvent(new app.dom.window.Event('submit',{cancelable:true}));await app.settle();
 assert.deepEqual(mutations.find(x=>x.action==='submitResource'),{action:'submitResource',title:'Fixture resource',content:'A private draft for review.'});
 denied=true;await app.click('Refresh');
 assert.match(app.root.textContent,/Access or request changed/);assert.doesNotMatch(app.root.textContent,/Fixture resource|Request 30000003/);
 assert.equal(app.root.querySelector('article'),null);assert.ok(calls.every(c=>['GET','POST'].includes(c)));
});
test('backgrounding and disposal clear private web content and late responses cannot restore it',async t=>{
 const app=fixture(t);let resolveRead,delay=false;
 const handle=app.mount(async()=>delay?new Promise(resolve=>{resolveRead=resolve}):{cases:[{id,status:'accepted',message:'SYNTHETIC PRIVATE MESSAGE',createdAt:'2026-12-26T09:00:00Z'}]});
 await app.settle();assert.match(app.root.textContent,/SYNTHETIC PRIVATE MESSAGE/);
 Object.defineProperty(document,'hidden',{configurable:true,value:true});
 document.dispatchEvent(new app.dom.window.Event('visibilitychange'));
 assert.doesNotMatch(app.root.textContent,/SYNTHETIC PRIVATE MESSAGE/);
 delay=true;Object.defineProperty(document,'hidden',{configurable:true,value:false});
 document.dispatchEvent(new app.dom.window.Event('visibilitychange'));assert.equal(typeof resolveRead,'function');
 handle.dispose();resolveRead({cases:[{id,status:'accepted',message:'LATE PRIVATE MESSAGE',createdAt:'2026-12-26T09:00:00Z'}]});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(app.root.textContent,'');
});

test('enabled minister artwork represents a confirmed empty queue, not loading or access denial',async t=>{
 const app=fixture(t);let mode='empty',finish;
 const api=()=>mode==='waiting'?new Promise(resolve=>{finish=resolve}):mode==='denied'?Promise.reject(Object.assign(Error('Denied'),{status:403})):Promise.resolve({cases:[],resources:[]});
 mode='waiting';app.mount(api,true);assert.equal(app.root.querySelector('img'),null);
 finish({cases:[],resources:[]});await app.settle();
 const illustration=app.root.querySelector('img');assert.ok(illustration);assert.equal(illustration.getAttribute('src'),'/artwork/ops-care-inbox.webp');assert.equal(illustration.alt,'');assert.match(app.root.textContent,/No requests awaiting your response/);
 mode='denied';await app.click('Refresh');assert.equal(app.root.querySelector('img'),null);assert.match(app.root.textContent,/Access or request changed/);
});
