import { worshipAudio } from './audio.mjs';
import { inviteQR } from './qr.mjs';
import { apiCredentials } from '../shared/request.mjs';
// A Live room receives only a broad theme on a deliberate tap. The participant
// path never takes a Clerk token, journal, check-in, transcript or recording.
import { moods } from '../../modules/recommendations/index.mjs';

const themes = {peace:'Peace', hope:'Hope', comfort:'Comfort', strength:'Strength', gratitude:'Gratitude', guidance:'Guidance'};
const cleanCode = value => String(value || '').trim().toUpperCase();
const validCode = code => /^[A-Z0-9]{6}$/.test(code);
const freshKey = () => crypto.randomUUID();
const refreshInterval = 8000;

async function participant(code, signal, share) {
  const response = await fetch(share ? '/api/live' : '/api/live?code='+code, {
    method: share ? 'POST' : 'GET',
    credentials:apiCredentials(), cache:'no-store', redirect:'error',
    signal:AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    ...(share ? {
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'share',code,token:share.token,theme:share.theme})
    } : {})
  });
  if (!response.ok) throw Object.assign(new Error('Room unavailable'), {status:response.status});
  const room = await response.json();
  if (room?.code !== code || typeof room.title !== 'string') throw Error('Unexpected session');
  return room;
}

export function liveSession({app,render,bar,button,icon,esc,art,api,notice,account,signIn,check}) {
  // Session tokens are scoped to this tab and cleared on sign-out or pagehide.
  const audio = worshipAudio({app,api,button});
  const consolePage=window.location.pathname.endsWith('/Console.html')||window.location.hostname==='console.mypromises.xyz';
  const inviteUrl=code=>{
    const url=new URL('/Promises.html',window.location.origin);
    if (consolePage && window.location.hostname==='console.mypromises.xyz') url.hostname='app.mypromises.xyz';
    url.hash='live='+code;
    return url.href;
  };
  const votes = new Map();
  let timer, task, room, hostCode, selection, pendingCreate;
  let invite = cleanCode(new URLSearchParams(window.location.hash.slice(1)).get('live'));
  if (validCode(invite)) {
    window.history.replaceState(window.history.state, '', window.location.pathname+window.location.search);
  } else invite = '';
  const canHost = () => !!account().userId&&!account().suspended;
  const host = () => !!room && hostCode === room.code && canHost();
  const message = text => {
    const node=app.querySelector('[data-live-status]');
    if(node)node.textContent=text;
  };
  function pause(){
    clearTimeout(timer);
    task?.abort();
    task=null;
  }
  function leave(){
    pause();
    audio.stop();
    room=null;
    selection=null;
  }
  function reset(){
    leave();
    votes.clear();
    pendingCreate=null;
    hostCode=null;
  }
  const status = '<p class="live-status" data-live-status role="status"></p>';
  function updateHostOptions(){
    const footer=app.querySelector('[data-host-options]');
    if(!footer)return;
    if(!canHost()){
      footer.innerHTML=account().configured&&!account().userId?button('liveSignIn','Sign in to host',consolePage?'primary':'link'):'';
      return;
    }
    footer.innerHTML=`${hostCode?button('liveResume','Return to '+hostCode,'secondary',hostCode):''}
      ${button('liveHost','Host a session',consolePage?'primary':'link')}`;
    app.querySelector('[data-resume]').innerHTML=button('liveResume','Resume as host','link');
  }
  function home(code=''){
    leave();
    const lead=consolePage
      ? '<small>Promises Console</small><h1>Host worship.</h1><section data-host-options></section>'
      : bar('Ignite Live')+'<h1>Join a session.</h1>';
    render('live',`${lead}
      <form class="live-form" id="live-join">
        <label for="live-code">Session code</label>
        <input id="live-code" placeholder="ABC123" maxlength="6" autocomplete="off" spellcheck="false"
          required autocapitalize="characters" value="${esc(code)}">
        <button class="primary" type="submit">Join session</button>
        <div data-resume></div>
      </form>${status}
      ${validCode(code)?`<a class="link" style="text-align:center;padding:16px 0" href="ignitepromises://live/${code}">Open in the app</a>`:''}
      ${consolePage?'':'<footer data-host-options></footer>'}`);
    updateHostOptions();
    app.querySelector('form').addEventListener('submit',event=>{
      event.preventDefault();
      join(app.querySelector('#live-code').value);
    });
  }
  function create(){
    if(!canHost())return home();
    leave();
    render('live-host',`${bar('Host a session','live')}
      <h1>Gather together.</h1>
      <form class="fields live-form">
        <label>Session name<input id="live-title" autocomplete="off" required maxlength="80" placeholder="Sunday service"></label>
        <label>Shared Scripture<select id="live-passage">
          <option value="">No shared verse</option>
          ${moods.map(m=>`<option value="${m.id}">${esc(m.ref)}</option>`).join('')}
        </select></label>
        <div data-passage></div>
        <button class="primary" type="submit">Start session</button>
      </form>${status}`);
    const form=app.querySelector('form');
    const passage=app.querySelector('#live-passage');
    passage.addEventListener('change',()=>{
      const item=moods.find(m=>m.id===passage.value);
      form.querySelector('[data-passage]').textContent=item?.verse || '';
    });
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const title=app.querySelector('#live-title').value.trim(), moodId=passage.value||null;
      if(!title)return message('Give your session a name.');
      if(/[\p{Cc}\p{Cf}<>]/u.test(title))return message('Use a plain session name without special symbols.');
      if(pendingCreate?.title!==title || pendingCreate?.moodId!==moodId){
        pendingCreate={action:'create',title,moodId,requestId:freshKey()};
      }
      run(()=>api('/api/live','POST',pendingCreate),data=>{
        pendingCreate=null;
        hostCode=data.code;
        enter(data);
      },'Couldn’t start this session. Try again.');
    });
  }
  function join(input){
    const code=cleanCode(input);
    if(!validCode(code))return message('Enter the six letters or numbers from your host.');
    run(signal=>participant(code,signal),enter,'Couldn’t join this session. Check the code or try again.');
  }
  function resume(input){
    if(!canHost())return home();
    const code=cleanCode(input || app.querySelector('#live-code').value);
    if(!validCode(code))return message('Enter the code of a session you started.');
    return run(()=>api('/api/live','POST',{action:'resume',code}),data=>{
      if(data.code!==code)throw Error('Unexpected session');
      hostCode=code;
      enter(data);
    },'Couldn’t resume this session. Check the code and your host account.');
  }

  // Keep public requests cancellable. A late authenticated response can never
  // reopen a room after leaving, closing a tab or changing identity.
  async function run(request,success,problem){
    if(task?.mutation)return;
    pause();
    const work=task=new AbortController();
    work.mutation=true;
    const controls=[...app.querySelectorAll('form input,form select,form button,.live-controls button,[data-act=liveRoom]')].filter(n=>!n.disabled);
    for(const node of controls)node.disabled=true;
    message('One moment…');
    try{
      const result=await request(work.signal);
      if(task===work) {
        if(!validCode(result?.code))throw Error('Invalid room');
        message('');
        success(result);
      }
    }catch(error){
      if(task!==work)return;
      if(error.status===410 && room)ended();
      else message(error.status===404?'Session not found. Check the code.':problem);
    }finally{
      if(task===work){
        task=null;
        controls.forEach(node=>{node.disabled=false;});
        schedule();
      }
    }
  }
  function inRoom(){
    return ['live-room','live-display'].includes(app.dataset.screen) && room;
  }
  function schedule(){
    clearTimeout(timer);
    if(inRoom()&&!document.hidden&&!task)timer=setTimeout(poll,refreshInterval);
  }
  async function poll(){
    if(!inRoom()||document.hidden||task)return;
    const work=task=new AbortController();
    try{
      const data=await participant(room.code,work.signal);
      if(task!==work)return;
      if(data.ended)return ended();
      room=data;
      const counts=app.querySelector('[data-live-counts]');
      if(counts)counts.innerHTML=summary();
      const node=app.querySelector('[data-live-connection]');
      if(node)node.textContent='';
    }catch(error){
      if(task!==work)return;
      if([404,410].includes(error.status))return ended();
      const node=app.querySelector('[data-live-connection]');
      if(node)node.textContent='Reconnecting…';
    }finally{
      if(task===work){task=null;schedule();}
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(!inRoom())return;
    if(document.hidden){
      if(!task?.mutation)pause();
    }else {clearTimeout(timer);poll();}
  });

  function summary(){
    const total=Number.isSafeInteger(room.total)?room.total:0;
    const counts=Object.entries(themes).map(([k,title])=>[title,room.counts?.[k]])
      .filter(([,n])=>Number.isInteger(n)&&n>=3&&n<=total).sort((a,b)=>b[1]-a[1]);
    return `<h2>${total} ${total===1?'response':'responses'}</h2>
      ${counts.length?counts.map(([title,count])=>`<div class="live-count">
        <span>${title}</span><meter min="0" max="${total}" value="${count}" aria-label="${title}"></meter><b>${count}</b></div>`).join(''):
        '<em>Themes appear after three people choose them.</em>'}`;
  }
  function enteredVote(){
    return votes.get(room.code)?.theme;
  }
  function enter(data){
    pause();
    room=data;
    if(room.ended)return ended();
    selection=enteredVote()||null;
    show();
  }
  function guestControls(){
    return `<section class="live-controls">
      <h2>What can we pray for?</h2>
      <div class="live-themes">${Object.entries(themes).map(([key,title])=>
        button('liveSelect',title,'secondary',key,`aria-pressed="${selection===key}"`)).join('')}</div>
      ${button('liveShare',enteredVote()?'Update theme':'Share theme','primary','','disabled')}
      ${enteredVote()?button('liveWithdraw','Remove my response','link'):''}
    </section>`;
  }
  function roles(){
    if (!canHost()) return account().configured ? button('liveSignIn','Sign in as a co-host','link') : '';
    const owner=host();
    return `<details style="margin-top:20px" data-moderation>
      <summary style="min-height:44px;cursor:pointer">${owner?'Co-host and moderation':'Co-host controls'}</summary>
      ${owner?`<label><input type="checkbox" data-end-permission> Allow this co-host to end the session</label>
        <p>One co-host can disconnect listeners and stop audio. Creating a new code replaces any existing co-host.</p>
        ${button('liveDelegate','Create co-host code','secondary')}
        <div data-invitation></div>${button('liveRevoke','Revoke co-host access','link')}`:
        `<label>One-time invitation<input data-role-code autocomplete="off" maxlength="36" spellcheck="false"></label>
        ${button('liveAccept','Accept role','secondary')}`}
      ${button('liveRole','Refresh moderation controls','link')}
      <div data-role-state role="status"></div>
    </details>`;
  }
  async function moderate(action,listener){
    const panel=app.querySelector('[data-moderation]');
    if (!panel || !room || !canHost() || panel.dataset.pending) return;
    const target=panel.querySelector('[data-role-state]');
    const invite=panel.querySelector('[data-invitation]');
    const body={action,code:room.code};
    if(action==='delegate'){
      body.token=freshKey();
      body.mayEnd=panel.querySelector('[data-end-permission]').checked;
    }
    if(action==='acceptRole') body.token=panel.querySelector('[data-role-code]').value.trim();
    if(action==='removeListener') body.listener=listener;
    if(action==='delegateEnd'&&!window.confirm('End this session for everyone?'))return;
    panel.dataset.pending='true';
    target.textContent='Checking access…';
    try{
      const data=await api('/api/live','POST',body);
      if(!panel.isConnected)return;
      if(data.ended)return ended();
      if(action==='delegate'){
        invite.innerHTML=`<label>Single-use code · expires in 10 minutes<input readonly value="${esc(body.token)}"></label>
          <em>Send this privately with the session code. Ask the recipient to sign in, join and open Co-host controls.</em>`;
        invite.querySelector('input').select();
        target.textContent='Invitation ready.';
        return;
      }
      if(action==='revokeRole'){
        invite.textContent='';
        target.textContent='Co-host access removed.';
        return;
      }
      if(action==='acceptRole')panel.querySelector('[data-role-code]').value='';
      if(data.accepted&&invite)invite.textContent='';
      const listeners=data.listeners.filter(id=>/^[\da-f-]{36}$/i.test(id));
      target.innerHTML=`<p>${data.accepted?'Co-host active. ':'No active co-host. '}${listeners.length} listening.</p>
        ${listeners.map(id=>button('liveRemove','Disconnect listener '+id.slice(0,6),'secondary',id)).join('')}
        ${data.onAir?button('liveHalt','Stop audio for everyone','link danger'):''}
        ${!host()&&data.mayEnd?button('liveDelegateEnd','End session for everyone','link danger'):''}`;
    }catch{
      target.textContent='No access. Check the invitation, account and session.';
    }finally{delete panel.dataset.pending;}
  }

  function show(display=false){
    if(!room)return home();
    pause();
    const reading=moods.find(m=>m.id===room.moodId);
    const passage=reading?`<blockquote class="live-verse">${esc(reading.verse)}<cite>${esc(reading.ref)} · WEB</cite></blockquote>`:'';
    const sound=`<section data-live-audio="${host()?'host':'guest'}">${audio.panel(host())}</section>`;
    const tally=`<section data-live-counts>${summary()}</section><span role="status" data-live-connection></span>`;
    if(display && host()){
      render('live-display',`${art('night')}<header class="between"><b>Ignite Live</b>
        ${button('liveRoom','Exit display','inline')}</header>
        <div class="live-stage"><div><h1>${esc(room.title)}</h1>${passage}
          <div class="live-invite">Scan to join or enter this code<strong>${room.code}</strong>${inviteQR(inviteUrl(room.code),244)}</div>
        </div>${tally}</div>`,true);
    }else{
      render('live-room',`${bar('Ignite Live','live')}
        <small>In session</small><h1>${esc(room.title)}</h1>
        <div class="between live-key"><strong>${room.code}</strong>${button('liveCopy','Copy invite','inline')}</div>
        ${host()?`<details style="margin:12px 0;text-align:center"><summary style="min-height:44px;cursor:pointer;padding-top:8px">Show invite QR code</summary>${inviteQR(inviteUrl(room.code))}</details>`:''}
        ${sound}${passage}${tally}
        ${host()?`<section class="live-controls">${button('livePresent','Show on screen')}${button('liveEnd','End session','link danger')}</section>`:guestControls()}
        ${roles()}${status}
        <footer>${host()?'':button('liveSupport','I’d like to follow Jesus','link')}
          ${button('livePersonal','My check-in','secondary')}${button(consolePage?'live':'today','Leave session','link')}</footer>`);
      audio.mount();
    }
    schedule();
  }
  function choose(key){
    if(!Object.hasOwn(themes,key)||!room||host())return;
    selection=key;
    for(const node of app.querySelectorAll('[data-act=liveSelect]'))node.setAttribute('aria-pressed',String(node.dataset.value===key));
    app.querySelector('[data-act=liveShare]').disabled=key===enteredVote();
  }
  function share(theme){
    if(!room || host() || (theme!==null&&!Object.hasOwn(themes,theme)))return;
    const code=room.code;
    if(!votes.has(code))votes.set(code,{token:freshKey(),theme:null});
    const vote=votes.get(code);
    return run(signal=>participant(code,signal,{token:vote.token,theme}),data=>{
      vote.theme=theme;
      enter(data);
      if(!data.ended)notice(theme?'Theme shared':'Response removed');
    },'Couldn’t update your response. Try again.');
  }
  function confirmEnd(){
    if(!host())return home();
    pause();
    render('live-confirm',`${bar('Ignite Live','liveRoom')}<h1>End this session?</h1>
      <p>Everyone in ${esc(room.title)} will stop receiving updates.</p>
      <div class="live-controls">${button('liveClose','End for everyone')}${button('liveRoom','Keep open','link')}</div>${status}`);
  }
  function close(){
    if(!host())return home();
    audio.stop();
    return run(()=>api('/api/live','POST',{action:'end',code:room.code}),ended,'Couldn’t end the session. Try again.');
  }
  function ended(){
    if(host())hostCode=null;
    if(room)votes.delete(room.code);
    leave();
    render('live-ended',`${bar('Ignite Live')}<h1>This session has ended.</h1>
      <footer>${button('livePersonal','My check-in')}${button('today','Back to Today','link')}</footer>`);
  }
  async function copy(){
    const code=room?.code;
    if(!code)return;
    try{
      await navigator.clipboard.writeText(inviteUrl(code));
      if(room?.code===code)notice('Invite link copied');
    }catch{if(room?.code===code)message('Share this code instead · '+code);}
  }
  return {
    invite, leave, reset, home, create, updateHostOptions,
    actions:{
      liveDelegate:()=>moderate('delegate'),liveRevoke:()=>moderate('revokeRole'),
      liveRole:()=>moderate('roleInfo'),liveAccept:()=>moderate('acceptRole'),
      liveRemove:id=>moderate('removeListener',id),liveHalt:()=>moderate('haltAudio'),
      liveDelegateEnd:()=>moderate('delegateEnd'),
      ...audio.actions(()=>room?.code,host),
      live:()=>home(), liveHost:create, liveSignIn:signIn, liveResume:resume, liveEnd:confirmEnd, liveClose:close,
      liveCopy:copy, liveSelect:choose, liveShare:()=>share(selection),liveWithdraw:()=>share(null),
      livePersonal:check, liveRoom:()=>show(),livePresent:()=>show(true)
    }
  };
}
