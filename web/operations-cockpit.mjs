import { initAccount, api, signIn, signOut } from './identity/index.mjs';

const $=id=>document.getElementById(id);
if(window.location.hostname==='cockpit.mypromises.xyz'){
  $('console-link').href='https://console.mypromises.xyz/';
  document.querySelectorAll('a[href="./Promises.html"]').forEach(link=>{link.href='https://app.mypromises.xyz/'});
}
let feedbackTimer,formDraft;
function feedback(label,error=false){
  window.clearTimeout(feedbackTimer);
  $('feedback').textContent=label;
  $('feedback').toggleAttribute('data-error',error);
  if(label)feedbackTimer=window.setTimeout(()=>{$('feedback').textContent=''},4500);
}
const time=value=>new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC';
const actions={
  'care.followup':'Sent follow-up','care.returned':'Returned a care request','care.concern':'Stopped contact for review',
  'care.reviewed':'Completed independent review','dashboard.read':'Opened operations dashboard','staff.denied':'Access denied',
  'reports.appealed':'Requested second review',
  'room.stopped':'Stopped a Live session','reports.read':'Viewed report queue','reports.resolved':'Resolved a report','reports.flagged':'Flagged a report',
  'reviewer.granted':'Granted review access','reviewer.revoked':'Revoked review access',
  'minister.applied':'Requested ministry access','minister.cancelled':'Withdrew ministry application','minister.returned':'Returned application',
  'staff.invited':'Created a staff invitation','staff.accepted':'Accepted a role','staff.declined':'Declined a role','staff.revoked':'Revoked a role',
  'health.read':'Viewed service health','safeguarding.read':'Viewed follow-up alerts',
  'care.prompted':'Asked member to choose again','care.claimed':'Took a follow-up','care.escalated':'Alerted safeguarding','care.rerouted':'Requested another minister',
  'live.resolved':'Reviewed a listener report','provider.enabled':'Enabled a provider','provider.paused':'Paused a provider',
  'incident.opened':'Opened an incident','incident.claimed':'Took an incident','incident.resolved':'Resolved an incident',
  'resource.submitted':'Submitted a resource','resource.published':'Published a resource','resource.rejected':'Rejected a resource','resource.retired':'Unpublished a resource',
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
// Layouts are constant. All remote values are appended as text nodes.
const healthPanel=`
  <section class="panel"><div class="row"><h2>Service health</h2><span class="badge">Last 15 minutes</span></div>
    <p>Recorded API calls, server errors, rate limits and 95th percentile response time.</p>
    <ul id="health"></ul>
  </section>
  <details><summary>System log</summary>
    <p>Latest 60 requests. Search by route, status or trace. Payloads, addresses and query strings are excluded.</p>
    <label>Filter requests<input type="search" id="eventSearch" maxlength="100" autocomplete="off"></label>
    <p id="eventsCount" role="status"></p><ul id="events"></ul>
  </details>
  <details><summary>Network log</summary>
    <p>Latest 20 Cockpit round trips from this browser, including connection time.</p><ul id="network"></ul>
  </details>
  <details><summary>Broadcast capacity estimate</summary>
    <p>Planning only. Validate provider quotas, failover and cost before an event. These are estimated audio payloads, excluding signalling, delivery overhead and redundancy.</p>
    <div class="row" id="sizing">
      <label>Listeners<select id="listeners"><option>300</option><option>10000</option><option>80000</option></select></label>
      <label>Audio · kbit/s<input required id="bitrate" type="number" min="8" max="512" value="128"></label>
      <label>Minutes<input required id="minutes" type="number" min="1" max="1440" value="60"></label>
      <label>US$ per GB (optional)<input id="egress" type="number" step="any" min="0" max="100"></label>
    </div><p id="forecast" role="status"></p>
  </details>
  <details><summary>Incidents</summary>
    <form id="incident">
      <label>Service<select name="category"><option value="audio">Live audio</option><option value="accounts">Accounts</option>
        <option value="sync">Sync</option><option value="ai">AI</option><option value="billing">Billing</option><option value="security">Security</option></select></label>
      <label>Priority<select name="priority"><option value="standard">Standard</option><option value="urgent">Urgent</option></select></label>
      <label>Request ID (optional)<input name="trace" maxlength="36" pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}" autocomplete="off"></label>
      <button class="accent">Open incident</button>
    </form><ul id="incidents"></ul>
  </details>`;
const carePanel=`<details open><summary>Follow-up alerts</summary>
    <p>Escalated requests and those waiting over 24 hours. A member can choose a new minister in Prayer and follow-up. Contact concerns are reserved for safeguarding. Only a claimed concern can show an explicitly shared reply.</p>
    <ul id="alerts"></ul></details>`;
function selectAction(name,label,choices,perform){
  const holder=node('div','','row'),select=node('select',''),go=node('button',label);
  select.setAttribute('aria-label',name);go.type='button';go.disabled=true;
  for(const [value,description] of [['',name],...choices]){
    const option=node('option',description);option.value=value;select.append(option);
  }
  select.onchange=()=>{go.disabled=!select.value};
  go.onclick=()=>{if(select.value&&confirm(label+'?'))refresh(perform(select.value))};
  holder.append(select,go);return holder;
}
function bindIncident(){
  $('incident').onsubmit=e=>{
    e.preventDefault();
    const {category,priority,trace}=e.currentTarget.elements;
    if(confirm('Open an incident for '+category.value+'?'))
      refresh({action:'incident',category:category.value,priority:priority.value,...(trace.value?{trace:trace.value.trim()}:{})});
  };
  function forecast(){
    const listeners=Number($('listeners').value),kbps=Number($('bitrate').value),minutes=Number($('minutes').value);
    if(![$('egress'),$('minutes'),$('bitrate')].every(field=>field.checkValidity())){
      $('forecast').textContent='Check your inputs.';return;
    }
    const gb=listeners*kbps*60*minutes/8000000;
    $('forecast').textContent=(listeners*kbps/1000).toLocaleString('en-GB')+' Mbit/s · '+gb.toLocaleString('en-GB',{maximumFractionDigits:2})+' GB'+
      ($('egress').value?' · US$'+(gb*Number($('egress').value)).toFixed(2)+' egress':'');
  }
  $('sizing').oninput=forecast;forecast();
}
function filterList(input,id){
  const needle=input.value.trim().toLocaleLowerCase('en-GB');
  const rows=[...$(id).children];
  for(const row of rows)row.hidden=!row.textContent.toLocaleLowerCase('en-GB').includes(needle);
  $(id+'Count').textContent=needle?rows.filter(x=>!x.hidden).length+' results':'';
}
function showHealth(data){
  list('health',(data.health||[]).map(x=>item(x.route+' · '+x.total+' calls',
    x.failures+' server errors · '+(x.denied||0)+' denied · '+x.throttled+' limited',node('span',x.p95+' ms p95','badge'))),'No recorded calls in this window.');
  const events=data.events||[];
  list('events',events.map(x=>{
    const li=item(x.method+' '+x.route+' · '+x.status+' · '+x.ms+' ms',time(x.at)+' · '+x.id);
    if(x.status>=400){
      const link=node('button','Link to incident');link.type='button';
      link.onclick=()=>{
        const form=$('incident');form.closest('details').open=true;
        form.elements.trace.value=x.id;
        form.elements.category.value=({live:'audio',media:'audio',me:'accounts',account:'accounts',
          billing:'billing',stripeWebhook:'billing',paystackWebhook:'billing',entries:'sync'})[x.route]||'security';
        form.elements.priority.focus();
      };
      li.append(link);
    }
    return li;
  }),'No recorded requests.');
  $('eventSearch').oninput=e=>filterList(e.target,'events');filterList($('eventSearch'),'events');
  list('incidents',(data.incidents||[]).map(x=>item(x.category+' · '+x.priority,time(x.opened)+' · '+x.id.slice(0,8)+(x.trace?' · '+x.trace:''),
    !x.claimed?action('Take incident',{action:'claimIncident',id:x.id}):
      x.mine||data.role==='admin'?selectAction('Outcome','Resolve incident',[['recovered','Service restored'],['mitigated','Impact reduced'],['duplicate','Duplicate'],['false-alarm','False alarm']],
        resolution=>({action:'resolveIncident',id:x.id,resolution})):node('span','Assigned','badge'))),'No open incidents.');
  list('network',network.map(x=>node('li',x)),'No completed round trips yet.');
}
function showAlerts(data){
  list('alerts',(data.alerts||[]).map(x=>{
    const label=x.concern?'Independent review · '+x.concern:'Request '+x.id.slice(0,8)+' · '+x.status;
    const li=item(label,x.id+' · '+time(x.opened)+' · '+(x.escalated?'Escalated':'Waiting')+(x.due?' · Due '+time(x.due):''),
      x.prompted?node('span','Member prompted','badge'):
      !x.claimed||Date.now()-new Date(x.claimed)>=86400000?action('Take follow-up',{action:'claimAlert',id:x.id}):
      !x.mine?node('span','Assigned','badge'):x.concern?action('Complete independent review',{action:'resolveConcern',id:x.id}):
      action('Ask member to choose another minister',{action:'promptHandover',id:x.id}));
    if(x.evidence)li.append(node('p',x.evidence,'reading'));
    return li;
  }),'No requests need follow-up.');
}
function adminFrame(){
  $('workspace').innerHTML=`
  <div class="metrics">
    <div class="tile"><p>Members with consent</p><span id="members"></span></div>
    <div class="tile"><p>New entries · 24 hours</p><span id="entries"></span></div>
    <div class="tile"><p>Live sessions</p><span id="rooms"></span></div>
    <div class="tile"><p>Reports awaiting review</p><span id="reports"></span></div>
  </div>
  <details><summary>Activity over seven days</summary>
    <p>First recorded consent, retained entries and sessions created by UTC day. Consent totals exclude unfinished registrations and deleted accounts.</p>
    <ul id="activity"></ul>
  </details>
  <section class="panel"><h2>Live now</h2>
    <p>Latest 100 active sessions. Audio health uses browser reports where available. A connection alone cannot confirm audible playback.</p><ul id="streams"></ul>
    <h3>Listener reports</h3><ul id="liveReports"></ul>
  </section>
  ${healthPanel}
  <details><summary>Content and providers</summary>
    <p id="trends"></p><h3>Prayer sources and readings · 7 days</h3>
    <p>Counts reflect saved entries only. Groups with fewer than five members are hidden.</p>
    <ul id="drafts"></ul><ul id="readings"></ul><h3>Open prayer reports by source</h3><ul id="models"></ul>
    <h3>Provider access</h3><p>Pause new provider requests across the service. Manage credentials in the deployment vault.</p>
    <ul id="controls"></ul>
  </details>
  ${carePanel}
  <details><summary>Ministry resources</summary>
    <p>Check the teaching, source and permissions before publishing to Prayer and follow-up.</p><ul id="resources"></ul>
  </details>
  <details><summary>Ministry applications</summary>
    <p>Check the applicant with the ministry directly. Confirm a reference, adult eligibility, training and affiliation before issuing an invitation.</p><ul id="applications"></ul>
  </details>
  <details><summary>Staff and ministers</summary>
    <p>Invite a verified member. Ask them to open Console for ministry or Cockpit for staff and sign in with two-step verification within 24 hours. Confirm the intended person and complete the role checks first.</p>
    <form id="invite" autocomplete="off">
      <label>Clerk user ID<input required name="user" pattern="user_[a-zA-Z0-9]{2,100}" placeholder="user_…" maxlength="105"></label>
      <label>Display name<input required name="displayName" maxlength="80"></label>
      <label>Role<select name="scope"><option value="reviewer">Prayer reviewer</option><option value="technical">Technical support</option>
        <option value="minister">Minister</option><option value="safeguarding">Safeguarding</option></select></label>
      <label>Access after acceptance<select name="days"><option value="1">1 day</option><option value="7">7 days</option><option value="30" selected>30 days</option></select></label>
      <label id="organisation"  hidden>Ministry name<input name="ministry" maxlength="100"></label>
      <label class="check"><input type="checkbox" name="verified" required>I verified this member’s identity and role.</label>
      <label class="check" id="vetting" hidden><input type="checkbox" name="checked">I verified their affiliation and completed safeguarding checks.</label>
      <button class="accent">Create invitation</button><button type="reset">Clear form</button>
    </form>
    <h3>Invitations and assignments</h3><ul id="assignments"></ul>
    <div id="legacy"><h3>Previous reviewer grants</h3><ul id="staff"></ul></div>
  </details>
  <section class="panel"><div class="row"><h2>Staff activity</h2><span class="badge">Latest 250 actions</span></div>
    <label>Filter by actor, role, event or reference<input type="search" id="auditSearch" maxlength="105" autocomplete="off"></label>
    <p id="historyCount" role="status"></p>
    <ul id="history"></ul></section>`;
  bindIncident();
  const form=$('invite');
  form.oninput=e=>{
    const fields=form.elements;
    if(e.target.type!=='checkbox') fields.checked.checked=fields.verified.checked=false;
    const minister=fields.scope.value==='minister',vetting=minister||fields.scope.value==='safeguarding';
    $('organisation').hidden=!minister;fields.ministry.required=minister;
    $('vetting').hidden=!vetting;fields.checked.required=vetting;
  };
  form.onreset=()=>{
    formDraft=null;
    $('organisation').hidden=$('vetting').hidden=true;
    form.elements.ministry.required=form.elements.checked.required=false;
  };
  if(formDraft&&formDraft.userId===account?.userId){
    for(const [name,value] of Object.entries(formDraft.values))form.elements[name].value=value;
    form.oninput({target:{}});
    const panel=form.closest('details');
    panel.open=true;formDraft=null;
  }
  form.onsubmit=e=>{
    e.preventDefault();
    const {user,scope,displayName,ministry,checked,verified,days}=form.elements;
    if(confirm('Invite '+user.value+' as '+scope.value+'?'))refresh({
      action:'invite',user:user.value.trim(),scope:scope.value,name:displayName.value.trim(),
      ministry:scope.value==='minister'?ministry.value.trim():null,verified:verified.checked,checked:checked.checked,days:Number(days.value)
    });
  };
}
function list(id,rows,empty='Nothing waiting.'){
  if(!$(id).contains(document.activeElement))$(id).replaceChildren(...(rows.length?rows:[node('li',empty)]));
}
function item(title,detail,...buttons){
  const li=node('li','','row'),label=node('div',title);
  if(detail)label.append(node('small',detail));
  li.append(label,...buttons);return li;
}
function showAdmin(data){
  showHealth(data);showAlerts(data);
  const t=data.trends;
  list('activity',(t?.activity||[]).map(x=>item(x.day,x.first+' first consents · '+x.saves+' saves · '+x.rooms+' sessions')),'No activity available.');
  $('trends').textContent=t?t.consents+' new members with consent in 24 hours · '+t.waiting+' care requests awaiting reply · '+t.flagged+' flagged reports':'';
  for(const key of ['drafts','readings'])list(key,Object.entries(t?.[key]||{}).sort((a,b)=>b[1]-a[1])
    .map(([label,count])=>item(label+' · '+count)),key==='drafts'?'No eligible prayer sources.':'No eligible readings.');
  list('models',Object.entries(t?.models||{}).map(([model,count])=>item(model+' · '+count)),'No open reports.');
  const names={generated:'AI prayer drafting',scripture:'Scripture service',music:'Music service'};
  list('controls',(data.controls||[]).filter(x=>x.provider!=='pro').map(x=>item(names[x.provider],(x.enabled?'Enabled':'Paused')+' · '+time(x.changed),
    action((x.enabled?'Pause ':'Enable ')+names[x.provider],{action:'control',provider:x.provider,enabled:!x.enabled}))));
  list('applications',(data.applications||[]).map(x=>{
    const li=item(x.name+' · '+x.ministry,x.user+' · '+time(x.submitted)+' · '+(x.proof==='letter'?'Ministry letter':'Church directory'));
    const label=node('label','','check'),checked=node('input','');
    checked.type='checkbox';
    label.append(checked,'I independently verified identity, age, affiliation, reference and safeguarding training.');
    const issue=action('Invite for 30 days',{action:'invite',application:x.id,scope:'minister',user:x.user,
      name:x.name,ministry:x.ministry,days:30,verified:true,checked:true});
    issue.disabled=true;checked.onchange=()=>{issue.disabled=!checked.checked};
    li.append(label,issue,selectAction('Request a correction','Return application',
      [['affiliation','Affiliation'],['reference','Reference'],['training','Training']],
      reason=>({action:'returnApplication',id:x.id,reason})));
    return li;
  }));
  list('assignments',(data.assignments||[]).map(x=>item(x.name+' · '+x.scope+' · '+x.user,
    (x.accepted?'Active':'Pending · '+(x.days||30)+' day term')+' until '+time(x.expires)+' · Approved by '+x.approver,
    action((x.accepted?'Revoke access for ':'Cancel invitation for ')+x.name,{action:'offboard',id:x.id}))));
  list('liveReports',(data.liveReports||[]).map(x=>item((x.title||'Ended session')+' · '+x.reason,time(x.at)+(x.handle?' · Room '+x.handle.slice(0,12):''),
    action('Mark reviewed',{action:'reviewLive',id:x.id}))));
  list('resources',(data.resources||[]).map(x=>{
    const li=item(x.title+' · '+x.status,time(x.submitted));
    li.append(node('p',x.content,'reading'));
    const review=(name,status)=>action(name,{action:'reviewResource',id:x.id,status});
    if(x.status==='pending'){
      const permission=node('label','','check'),editorial=node('label','','check');
      const rights=node('input',''),checked=node('input','');
      rights.type=checked.type='checkbox';
      permission.append(rights,'I verified the source and publication rights.');
      editorial.append(checked,'I checked the teaching and readability.');
      const publish=action('Publish',{action:'reviewResource',id:x.id,status:'published',rights:true,accessible:true},'accent');
      publish.disabled=true;
      rights.onchange=checked.onchange=()=>{publish.disabled=!(rights.checked&&checked.checked)};
      li.append(permission,editorial,publish,review('Return for revision','rejected'));
    }else li.append(review('Unpublish','retired'));
    return li;
  }));
}
function paint(data){
  $('tools').hidden=false;
  $('pause').hidden=!['admin','technical','safeguarding'].includes(data.role);
  if($('workspace').dataset.role!==data.role){
    $('workspace').replaceChildren();
    $('workspace').dataset.role=data.role;
  }
  if(data.role==='admin'){
    $('title').textContent='Operations';
    if(!$('history'))adminFrame();
    for(const key of ['members','entries','rooms','reports'])$(key).textContent=data.metrics[key].toLocaleString('en-GB');
    if(!$('streams').contains(document.activeElement)){
      const streams=data.rooms.map(({handle,host,title,started,audio,audience,relay,quality})=>{
        const li=node('li','','row');
        const label=node('div',title);
        label.append(node('small','Host '+host+' · Room '+handle.slice(0,12)+' · '+time(started)),
          node('small',audio?audio.connected+' of '+audio.limit+' audio seats connected':relay?'External broadcast configured':'No active audio feed'));
        if(audience)label.append(node('small',audience.admitted+' participants · '+audience.waiting+' waiting'));
        if(quality)label.append(node('small',quality.seatLeases+' seat leases · '+quality.plays+' playback starts · '+quality.current+' recent audio check-ins'),
          node('small', (quality.samples?'Start p95 '+quality.p95+' ms over '+quality.samples+' samples':'No start samples')+
          ' · '+quality.stalls+' stalls · '+quality.reconnects+' reconnects · '+quality.lost+' packets lost'));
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
    $('auditSearch').oninput=e=>filterList(e.target,'history');filterList($('auditSearch'),'history');
    $('legacy').hidden=!data.staff.length;
    showAdmin(data);
    showStatus('Updated '+time(data.metrics.observed)+(paused?' · Updates paused':' · Refreshes every 15 seconds'));
  }else if(data.role==='technical'||data.role==='safeguarding'){
    const support=data.role==='technical';
    $('title').textContent=support?'Technical support':'Safeguarding';
    if(!$('workspace').childElementCount){
      $('workspace').innerHTML=support?healthPanel:carePanel;
      if(support)bindIncident();
    }
    if(support)showHealth(data);else showAlerts(data);
    showStatus('Updated '+time(Date.now())+(paused?' · Updates paused':' · Refreshes every 15 seconds'));
  }else if(data.role==='invited'){
    const {id,name,scope,ministry,expires,days=30}=data.invitation;
    $('workspace').dataset.scope=scope;
    $('title').textContent='Staff invitation';
    const panel=node('article','');
    const agreement=node('label','','check'),checked=node('input','');
    checked.type='checkbox';agreement.append(checked,'I completed role induction and agree to protect member confidentiality.');
    const accept=action('Accept invitation',{action:'acceptInvite',id,induction:true},'accent');
    accept.disabled=true;checked.onchange=()=>{accept.disabled=!checked.checked};
    panel.append(node('h2',name+' · '+(ministry||scope)),node('p','Invitation expires '+time(expires)+'. Access lasts '+days+(days===1?' day.':' days.')),
      node('p','Use only your assigned queue, return conflicts and raise concerns with the duty lead.'),
      agreement,accept,action('Decline invitation',{action:'declineInvite',id}));
    $('workspace').replaceChildren(panel);
    showStatus('Accept only if this assignment matches your role.');
  }else if(data.role==='reviewer'){
    $('title').textContent='Prayer reports';
    $('workspace').replaceChildren();
    showStatus('Showing submitted prayers only. Refresh to check for new reports.');
    if(!data.cases.length)$('workspace').append(node('article','No reports awaiting review.'));
    for(const {id,status,createdAt,payload,appeal} of data.cases){
      const article=node('article','');
      article.append(node('h2',payload.ref),node('p',time(createdAt)+' · '+payload.reason+' · '+(payload.revision||payload.model)+' · '+(appeal?'Independent second review':status)),
        node('p',payload.prayer,'prayer'));
      const controls=node('div','','row');
      if(status==='open')controls.append(action('Flag for review',{id,action:'flag'}));
      controls.append(selectAction('Review decision','Mark resolved',[['reviewed','Review completed'],['referred','Concern confirmed']],
        outcome=>({id,action:'resolve',outcome})));
      article.append(controls);$('workspace').append(article);
    }
  }
}
async function refresh(command){
  if(busy||!account?.userId||account.suspended)return;
  clearTimeout(timer);
  const current=epoch;
  let committed=false;
  busy=true;
  $('refresh').disabled=true;
  try{
    if(command){
      await api('/api/cockpit','POST',command);
      committed=true;
      if(current!==epoch)return;
      document.activeElement?.blur?.();
      if(command.action==='incident')$('incident').reset();
      if(command.action==='invite'){$('invite').reset();$('invite').oninput({target:{}})}
      if(command.action==='declineInvite'||(command.action==='acceptInvite'&&$('workspace').dataset.role==='invited'&&
        $('workspace').dataset.scope==='minister')){
        $('workspace').replaceChildren();
        showStatus(command.action==='declineInvite'?'Invitation declined.':'Invitation accepted. Open Console for your assignments.');
        return;
      }
    }
    const start=performance.now();
    const data=await api('/api/cockpit');
    if(current!==epoch)return;
    network=[new Date().toLocaleTimeString('en-GB')+' · Cockpit API · '+Math.round(performance.now()-start)+' ms',...network].slice(0,20);
    paint(data);
    if(command)feedback(command.action==='invite'?'Invitation created.':command.action==='stop'?'Session ended.':'Change saved.');
    if(!$('pause').hidden&&!paused&&!document.hidden)timer=setTimeout(()=>refresh(),15000);
  }catch(error){
    if(current!==epoch)return;
    if(command&&[400,409,429].includes(error?.status)){
      const copy=error.status===409?'This item changed. Refresh and try again.':
        error.status===429?'Wait a moment before trying again.':'Check your entries and try again.';
      feedback(copy,true);showStatus(copy,true);
      if(!$('pause').hidden&&!paused&&!document.hidden)timer=setTimeout(()=>refresh(),15000);
      return;
    }
    formDraft=null;
    $('workspace').replaceChildren();$('tools').hidden=false;$('pause').hidden=true;
    if(committed)return showStatus('Change saved. Refresh to reload your workspace.',true);
    showStatus(error?.code==='mfa_required'?'Verify your sign-in again. Privileged changes require two-step verification within five minutes.':error?.code==='staff_required'?'This account has no current staff assignment.':
      'Could not verify staff access. Sign in again using two-step verification or contact your administrator.',true);
  }finally{if(current===epoch){busy=false;$('refresh').disabled=false;}}
}
function clear(){
  epoch++;clearTimeout(timer);network=[];formDraft=null;feedback('');busy=false;paused=false;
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
  if(document.hidden){
    const form=$('invite');
    const draft=!busy&&form&&form.closest('details').open?{userId:account?.userId,
      values:Object.fromEntries(['user','displayName','ministry','scope','days'].map(key=>[key,form.elements[key].value]))}:null;
    clear();formDraft=draft;showStatus('Access paused.');
  }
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
