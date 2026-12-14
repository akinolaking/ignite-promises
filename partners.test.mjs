import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {partnerUI} from './web/partners/index.mjs';
import {validAfterPause,updatePause} from './server/modules/identity/providers/clerk.mjs';

test('a persisted pause cutoff blocks old sessions after reactivation, even if provider revocation is delayed',async()=>{
  const owner='user_owner';
  let revoked=[],settings={};
  const entry={userId:owner,id:'earlier',createdAt:Date.now()-1000,status:'active'};
  const future={...entry,id:'future',createdAt:entry.createdAt+86400000};
  const foreign={...entry,id:'different',userId:'user_guest'};
  const clerk={
    users:{async updateUserMetadata(id,{privateMetadata}){settings={...settings,...privateMetadata};return {id,privateMetadata:settings};}},
    sessions:{
      async getSessionList(opts){assert.equal(opts.userId,owner);assert.equal(opts.status,'active');return {data:[entry,future,foreign]};},
      async revokeSession(id){revoked.push(id);throw Error('delayed');}
    }
  };
  await updatePause(clerk,owner,true);
  assert.equal(settings.selfPaused,true);
  assert.deepEqual(revoked,['earlier']);
  const cutoff=settings.promisesPauseCutoff;
  await updatePause(clerk,owner,false);
  assert.equal(settings.selfPaused,false);assert.equal(settings.promisesPauseCutoff,cutoff);
  assert.equal(validAfterPause(entry,owner,entry.id,cutoff),false);
  assert.equal(validAfterPause(foreign,owner,foreign.id,cutoff),false);
  assert.equal(validAfterPause(future,owner,future.id,cutoff),true);
  assert.equal(validAfterPause({...future,status:'revoked'},owner,future.id,cutoff),false);
  assert.equal(validAfterPause({...future,actor:{id:'actor'}},owner,future.id,cutoff),false);
});

const id='11111111-1111-1111-1111-111111111111';
function browser(t,link){
  const dom=new JSDOM('<main></main>',{url:'https://app.mypromises.xyz/Promises.html'});
  const previous={};
  for(const key of ['location','document','window']){previous[key]=global[key];global[key]=dom.window[key];}
  const account={userId:'user_sample',adFree:true};
  const log=[],notices=[];
  window.confirm=()=>true;
  const ui=partnerUI({
    api:async (path,method,body)=>{
      assert.equal(path,'/api/partners');
      if(!body)return {links:[link]};
      log.push(body);
      if(body.action==='prepare')return {token:'b'.repeat(64)};
      if(body.action==='verify')link.unverified=false;
      return {};
    },
    account:()=>account,
    render:(_page,html)=>{document.querySelector('main').innerHTML=html;},
    bar:()=>'',button:(act,label,cls,value)=>'<button data-act="'+act+'" data-value="'+value+'">'+label+'</button>',
    notice:text=>notices.push(text),esc:text=>String(text??'').replaceAll('<','&lt;')
  });
  t.after(()=>{ui.reset();dom.window.close();for(const [k,v] of Object.entries(previous))if(v===undefined)delete global[k];else global[k]=v;});
  return {ui,log,notices,body:()=>document.querySelector('main').textContent};
}

test('web verification requires entry of the independent code and displays a safe claimant name',async t=>{
  const {ui,body,log}=browser(t,{linkId:id,name:'<script>claim</script>',owner:true,unverified:true,expiresAt:new Date(Date.now()+60000)});
  await ui.home();
  assert.match(body(),/Ask your friend/);
  assert.equal(document.querySelector('script'),null);
  assert.equal(document.querySelector('[data-act="partnerGhost"]'),null);
  const field=document.querySelector('#partner-code');
  field.value='abc';
  await ui.actions.partnerVerify(id);
  assert.deepEqual(log,[]);
  field.value='12ab34cd';
  await ui.actions.partnerVerify(id);
  assert.deepEqual(log,[{action:'verify',code:'12ab34cd',id}]);
  assert.ok(document.querySelector('[data-act="partnerGhost"]'));
});

test('web sharing never includes the journal, original words or prior reading',async t=>{
  const {ui,body,log}=browser(t,{linkId:id,name:'Joy',owner:true});
  const item={id:'sad',label:'Sad',confirmedAt:Date.now(),reflection:'private writing',draft:'personal'};
  document.querySelector('main').innerHTML='<button data-act="shareFeeling"></button>';
  await ui.share({...item,reopened:true});
  assert.deepEqual(log,[]);
  await ui.share(item);
  assert.match(body(),/Share “Sad” with Joy/);
  assert.ok(document.querySelector('[data-act="reading"]'));
  assert.equal(log.length,0);
  await ui.actions.partnerApprove('week');
  const approved={id,moodId:'sad',confirmedAt:item.confirmedAt,scope:'week'};
  assert.deepEqual(log,[{action:'prepare',...approved},{action:'share',...approved,token:'b'.repeat(64)}]);
  await ui.actions.partnerApprove('week');
  assert.equal(log.length,2);
  assert.doesNotMatch(JSON.stringify(log),/personal|private writing/);
});
