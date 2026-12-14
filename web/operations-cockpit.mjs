import { initAccount, api, signIn, signOut } from './identity/index.mjs';

const $=id=>document.getElementById(id);
const time=value=>new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC';
const actions={
  'room.stopped':'Stopped a Live session','reports.read':'Viewed report queue','reports.resolved':'Resolved a report','reports.flagged':'Flagged a report',
  'reviewer.granted':'Granted review access','reviewer.revoked':'Revoked review access',
  'care.read':'Viewed assigned requests','care.accepted':'Accepted assignment','care.responded':'Sent an in-app reply','care.closed':'Closed assignment'
};
let account,epoch=0,timer,paused=false,busy=false,network=[];
function showStatus(s,error=false){
  $('status').textContent=s;
  $('status').toggleAttribute('data-error',error);
}
function node(tag,label,cls){
  const el=document.createElement(tag);el.textContent=label;if(cls)el.className=cls;
  return el;
}
function action(label,data,cls) {
  const button=node('button',label,cls);
  button.type='button';
  button.addEventListener('click',()=>{
    if(confirm(label+'?'))refresh(data);
  });
  return button;
}
function adminFrame(){
  $('workspace').innerHTML=`
  <div class="metrics">
    <div class="tile"><p>Members with consent</p><span id="members"></span></div>
    <div class="tile"><p>New entries · 24 hours</p><span id="entries"></span></div>
    <div class="tile"><p>Live sessions</p><span id="rooms"></span></div>
    <div class="tile"><p>Reports awaiting review</p><span id="reports"></span></div>
  </div>
  <section class="panel"><h2>Live now</h2>
    <p>Latest 100 sessions. Audio counts reflect active connections.</p><ul id="streams"></ul>
  </section>
  <details><summary>Reviewer access</summary>
    <p>Grant a verified staff account access to submitted prayer reports for 30 days. Reviewers need a recent second factor. They cannot view journals.</p>
    <form id="grant"><label>Staff Clerk user ID<input required autocomplete="off" name="reviewer" pattern="user_[a-zA-Z0-9]{2,100}" placeholder="user_…" maxlength="105"></label><button class="accent">Grant review access</button></form>
    <h3>Temporary grants</h3><ul id="staff"></ul>
  </details>
  <details><summary>Connection history</summary><p>API round trips from this browser. These samples describe the connection to Cockpit.</p><ul id="network"></ul></details>
  <section class="panel"><div class="row"><h2>Staff activity</h2><span class="badge">Latest 80 actions</span></div>
    <ul id="history"></ul></section>`;
  $('grant').addEventListener('submit',e=>{
    e.preventDefault();
    const reviewer=e.currentTarget.elements.reviewer.value.trim();
    if(confirm('Grant review access to '+reviewer+' for 30 days?'))refresh({action:'grant',reviewer});
  });
}
function paint(data){
  $('tools').hidden=false;
  $('pause').hidden=data.role!=='admin';
  if(data.role==='admin'){
    $('title').textContent='Operations';
    if(!$('history'))adminFrame();
    for(const key of ['members','entries','rooms','reports'])$(key).textContent=data.metrics[key].toLocaleString('en-GB');
    if(!$('streams').contains(document.activeElement)){
      const streams=data.rooms.map(({handle,host,title,started,audio})=>{
        const li=node('li','','row');
        const label=node('div',title);
        label.append(node('small','Host '+host+' · '+time(started)),
          node('small',audio?audio.connected+' of '+audio.limit+' audio seats connected':'No active audio feed'));
        const controls=node('div','','row');
        const reason=node('select','');
        reason.setAttribute('aria-label','Reason to end '+title);
        for(const [value,caption] of [['','Choose reason'],['safety','Safety'],['abuse','Abuse'],['rights','Music rights']]){
          const option=node('option',caption);option.value=value;reason.append(option);
        }
        const stop=node('button','End session');stop.disabled=true;
        reason.onchange=()=>{stop.disabled=!reason.value};
        stop.onclick=()=>{if(reason.value&&confirm('End “'+title+'” now for everyone? This cannot be undone.'))
          refresh({action:'stop',handle,reason:reason.value})};
        controls.append(reason,stop);li.append(label,controls);return li;
      });
      $('streams').replaceChildren(...(streams.length?streams:[node('li','No active sessions.')]));
    }
    const staffRows=data.staff.map(({reviewer,expiresAt})=>{
      const li=node('li','','row');
      const label=node('div',reviewer);
      label.append(node('small','Expires '+time(expiresAt)));
      li.append(label,action('Revoke '+reviewer,{action:'revoke',reviewer}));
      return li;
    });
    if(!$('staff').contains(document.activeElement))$('staff').replaceChildren(...(staffRows.length?staffRows:[node('li','No temporary grants.')]));
    const logs=data.audit.map(x=>{
      const row=node('li','');
      const name=node('span',x.actor);name.append(node('small',x.role));
      const event=node('span',actions[x.event]||x.event);
      if(x.subject)event.append(node('small',x.subject));
      row.append(node('time',time(x.at)),name,event);
      return row;
    });
    $('history').replaceChildren(...(logs.length?logs:[node('li','No staff actions recorded yet.')]));
    $('network').replaceChildren(...network.map(x=>node('li',x)));
    showStatus('Updated '+time(data.metrics.observed)+(paused?' · Updates paused':' · Refreshes every 15 seconds'));
  }else{
    $('title').textContent='Prayer reports';
    $('workspace').replaceChildren();
    showStatus('Showing submitted prayers only. Refresh to check for new reports.');
    if(!data.cases.length)$('workspace').append(node('article','No reports awaiting review.'));
    for(const {id,status,createdAt,payload} of data.cases){
      const article=node('article','');
      article.append(node('h2',payload.ref),node('p',time(createdAt)+' · '+payload.reason+' · '+payload.model+' · '+status),
        node('p',payload.prayer,'prayer'));
      const controls=node('div','','row');
      if(status==='open')controls.append(action('Flag for review',{id,action:'flag'}));
      controls.append(action('Mark resolved',{id,action:'resolve'},'accent'));
      article.append(controls);$('workspace').append(article);
    }
  }
}
async function refresh(command){
  if(busy||!account?.userId||account.suspended)return;
  clearTimeout(timer);
  const current=epoch;
  busy=true;
  $('refresh').disabled=true;
  try{
    if(command){
      await api('/api/cockpit','POST',command);
      if(current!==epoch)return;
      document.activeElement?.blur?.();$('grant')?.reset();
    }
    const start=performance.now();
    const data=await api('/api/cockpit');
    if(current!==epoch)return;
    network=[new Date().toLocaleTimeString('en-GB')+' · Cockpit API · '+Math.round(performance.now()-start)+' ms',...network].slice(0,20);
    paint(data);
    if(data.role==='admin'&&!paused&&!document.hidden)timer=setTimeout(()=>refresh(),15000);
  }catch(error){
    if(current!==epoch)return;
    $('workspace').replaceChildren();$('tools').hidden=false;$('pause').hidden=true;
    showStatus(error?.code==='staff_required'?'This account has no current staff assignment.':
      'Could not verify staff access. Sign in again using two-step verification or contact your administrator.',true);
  }finally{if(current===epoch){busy=false;$('refresh').disabled=false;}}
}
function clear(){
  epoch++;clearTimeout(timer);network=[];busy=false;paused=false;
  $('pause').textContent='Pause updates';
  $('workspace').replaceChildren();$('tools').hidden=true;$('title').textContent='Staff access';
}
$('pause').onclick=()=>{
  paused=!paused;clearTimeout(timer);
  $('pause').textContent=paused?'Resume updates':'Pause updates';
  if(paused)showStatus('Updates paused.');else refresh();
};
$('refresh').onclick=()=>refresh();
$('auth').onclick=()=>account?.userId?signOut():signIn();
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clear();showStatus('Access paused.');}
  else if(account?.userId&&!account.suspended)refresh();
  else showStatus('Sign in with your staff account.');
});
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
initAccount(state=>{
  clear();
  account=state;
  $('auth').hidden=!state.configured;
  $('auth').textContent=state.userId?'Sign out':'Sign in';
  if(!state.userId||state.suspended)return showStatus(state.suspended?'Account access is paused.':
    state.configured?'Sign in with your staff account and two-step verification.':'Account service unavailable.');
  refresh();
});
