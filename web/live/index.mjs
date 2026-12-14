import { worshipAudio } from './audio.mjs';
import { inviteQR } from './qr.mjs';
import { apiCredentials, apiPath } from '../shared/request.mjs';
// A Live room receives only a broad theme on a deliberate tap. The participant
// path never takes a Clerk token, journal, check-in, transcript or recording.
import { moods, songSuggestions } from '../../modules/recommendations/index.mjs';

const themes = {peace:'Peace', hope:'Hope', comfort:'Comfort', strength:'Strength', gratitude:'Gratitude', guidance:'Guidance'};
const cleanCode = value => String(value || '').trim().toUpperCase();
const validCode = code => /^[A-Z0-9]{6}$/.test(code);
const freshKey = () => crypto.randomUUID();
const refreshInterval = 8000;

async function participant(code, signal, command) {
  const response = await fetch(apiPath(command ? '/api/live' : '/api/live?code='+code), {
    method: command ? 'POST' : 'GET', keepalive:command?.action==='depart',
    credentials:apiCredentials(), cache:'no-store', redirect:'error',
    signal:AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    ...(command ? {
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code,...command})
    } : {})
  });
  if (!response.ok) throw Object.assign(new Error('Room unavailable'), {status:response.status});
  const room = await response.json();
  if (room?.code !== code || (typeof room.title !== 'string' && !room.ok)) throw Error('Unexpected session');
  return room;
}

export function liveSession({app,render,bar,button,icon,esc,art,api,notice,account,signIn,check}) {
  // Session tokens are scoped to this tab and cleared on sign-out or pagehide.
  const audio = worshipAudio({app,api,button});
  const consolePage=window.location.pathname.endsWith('/Console.html')||(window.location.hostname==='console.mypromises.xyz'&&window.location.pathname==='/');
  const personal=['console.mypromises.xyz','cockpit.mypromises.xyz','app.mypromises.xyz'].includes(window.location.hostname)
    ?'https://app.mypromises.xyz/':'./Promises.html';
  const personalLink='<a class="link" href="'+personal+'">Personal app</a>';
  const personalNav=document.querySelector('.console-top a');
  if(consolePage&&personalNav)personalNav.href=personal;
  const inviteUrl=code=>{
    const {hostname,origin}=window.location;
    if (['mypromises.xyz','app.mypromises.xyz','console.mypromises.xyz','live.mypromises.xyz'].includes(hostname)) {
      return 'https://live.mypromises.xyz/j/'+code;
    }
    const preview=apiCredentials(hostname)==='same-origin' && !window.Clerk?.publishableKey?.startsWith('pk_live_');
    if (preview || hostname==='ignite-promises-testing.vercel.app') return 'https://ignite-promises-testing.vercel.app/j/'+code;
    const url=new URL('/Promises.html',origin);
    url.hash='live='+code;
    return url.href;
  };
  const votes = new Map();
  function visitor(code) {
    if (!votes.has(code)) votes.set(code,{token:freshKey(),theme:null});
    return votes.get(code);
  }
  function renew(code,signal) {
    return participant(code,signal,{action:'join',token:visitor(code).token});
  }
  const startTime=data=>new Date(data.startsAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  const pending=data=>data.scheduled || (!host() && data.admissionRequired && !data.admitted);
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
  function stopPlayer(){
    const player=app.querySelector('[data-broadcast-player]');
    if (player?.hasAttribute('src')) {
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
  }
  function leave(){
    stopPlayer();
    pause();
    audio.stop();
    if (room?.admissionRequired && !room.ended && !host() && votes.has(room.code)) {
      participant(room.code,new AbortController().signal,{action:'depart',token:visitor(room.code).token}).catch(()=>{});
    }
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
      ${button('liveHost','Host a session',consolePage?'primary':'link')}
      ${consolePage?button('out','Sign out','link'):''}`;
    app.querySelector('[data-resume]').innerHTML=button('liveResume','Resume with this code','link');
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
  function hostDraft(){
    return app.dataset.screen==='live-host' && Boolean(app.querySelector('#live-title')?.value.trim()||
      app.querySelector('#live-start')?.value||app.querySelector('#live-passage')?.value);
  }
  function exitWarning(){
    return hostDraft()?'Discard this session draft?':audio.broadcasting()?
      'Stop broadcasting audio from this device and leave the room? The session will stay open.':'';
  }
  app.addEventListener('click',event=>{
    if(!app.dataset.screen?.startsWith('live')||!event.target.closest?.('[data-act=today],[data-act=livePersonal]'))return;
    const prompt=exitWarning();
    if(prompt&&!window.confirm(prompt)){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  function cancelCreate(){
    if(task?.mutation)return;
    if(hostDraft()&&!window.confirm('Discard this session draft?'))return;
    pendingCreate=null;home();
  }
  function backToLobby(){
    if(task?.mutation)return;
    if(audio.broadcasting()&&!window.confirm('Stop broadcasting audio from this device and leave the room? The session will stay open.'))return;
    home();
  }
  function restoreRoom(){
    const selector=app.dataset.screen==='live-display'?'[data-act=livePresent]':'[data-act=liveEnd]';
    show();
    app.querySelector(selector)?.focus();
  }
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented||event.repeat||document.querySelector('dialog[open]')||
       !app.dataset.screen?.startsWith('live')||task?.mutation)return;
    // Never turn Escape on a file picker or an open menu into an exit.
    if(event.target?.matches?.('select,input[type=file],input[type=datetime-local]'))return;
    if(['live-display','live-confirm'].includes(app.dataset.screen)){event.preventDefault();restoreRoom();}
    else if(app.dataset.screen==='live-host'){event.preventDefault();cancelCreate();}
  });
  window.addEventListener('beforeunload',event=>{
    if(!exitWarning())return;
    event.preventDefault();event.returnValue=true;
  });
  function create(){
    if(!canHost())return home();
    leave();
    render('live-host',`${bar('Host a session','liveCancelCreate')}
      <h1>Gather together.</h1>
      <form class="fields live-form">
        <label>Session name<input id="live-title" autocomplete="off" required maxlength="80" placeholder="Sunday service"></label>
        <label>Shared Scripture<select id="live-passage">
          <option value="">No shared verse</option>
          ${moods.map(m=>`<option value="${m.id}">${esc(m.ref)}</option>`).join('')}
        </select></label>
        <div data-passage></div>
        <label>Start later · optional<input type="datetime-local" id="live-start"></label>
        <em>Sessions run for up to three hours. Times are shown in your local time.</em>
        <button class="primary" type="submit">Start session</button>
        ${button('liveCancelCreate','Cancel','link')}
      </form>${status}`);
    const form=app.querySelector('form');
    const start=form.querySelector('#live-start');
    start.addEventListener('input',()=>{
      form.querySelector('[type=submit]').textContent=start.value?'Schedule session':'Start session';
    });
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
      const date=new Date(start.value);
      if(start.value&&!Number.isFinite(+date))return message('Choose a valid start time.');
      const startsAt=start.value?date.toISOString():undefined;
      if (startsAt && (Date.parse(startsAt)<Date.now() || Date.parse(startsAt)>Date.now()+90*86400000)) {
        return message('Choose a future time within the next 90 days.');
      }
      if(pendingCreate?.title!==title || pendingCreate?.moodId!==moodId || pendingCreate?.startsAt!==startsAt){
        pendingCreate={action:'create',title,moodId,requestId:freshKey(),...(startsAt?{startsAt}:{})};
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
    if (canHost() && code===hostCode) return resume(code);
    run(async signal=>{
      const lobby=await participant(code,signal);
      return lobby.admissionRequired && !lobby.ended ? renew(code,signal) : lobby;
    },enter,'Couldn’t join this session. Check the code or try again.');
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
    const controls=[...app.querySelectorAll('form input,form select,form button,.live-controls button,[data-act=liveRoom],[data-act=liveCancelCreate],[data-act=liveBack]')].filter(n=>!n.disabled);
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
      else if(error.status===429)message('Please wait a moment before trying again.');
      else if(error.status===403)message('Access changed. Check your sign-in or ask the host.');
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
      const data=room.admissionRequired
        ? (host()?await api('/api/live','POST',{action:'resume',code:room.code}):await renew(room.code,work.signal))
        : await participant(room.code,work.signal);
      if(task!==work)return;
      if(data.ended)return ended();
      if (data.code!==room.code) throw Error('Unexpected session');
      if (!!pending(room)!==!!pending(data) || room.position!==data.position || (!host() && room.locked!==data.locked)) {
        if (pending(data)) audio.stop();
        return enter(data);
      }
      if (room.playback?.split('?')[0]!==data.playback?.split('?')[0] || room.relayActive!==data.relayActive){
        stopPlayer();
        return enter(data);
      }
      room=data;
      const counts=app.querySelector('[data-live-counts]');
      if(counts)counts.innerHTML=summary();
      const node=app.querySelector('[data-live-connection]');
      if(node)node.textContent='';
    }catch(error){
      if(task!==work)return;
      if([404,410].includes(error.status))return ended();
      if(error.status===403){
        home();
        return message('You no longer have access to this session.');
      }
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
    stopPlayer();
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
  function reportControls(){
    return `${room.admitted?`<details style="margin-top:16px">
      <summary style="min-height:44px;cursor:pointer">Report this session</summary>
      <label>What happened?<select data-reason style="display:block;width:100%;min-height:44px;margin:8px 0">
        <option value="content">Inappropriate content</option><option value="safety">Safety concern</option>
        <option value="sound">Audio problem</option></select></label>
      ${button('liveReport','Send report','secondary')}
      <p data-report-result role="status"></p>
    </details>`:''}`;
  }
  async function report(){
    if(!room?.admitted || host())return;
    const control=app.querySelector('[data-act=liveReport]');
    if (!control || control.disabled)return;
    const result=app.querySelector('[data-report-result]');
    const reason=app.querySelector('[data-reason]').value;
    control.disabled=true;
    try {
      await participant(room.code,new AbortController().signal,{action:'report',token:visitor(room.code).token,reason});
      result.textContent='Sent to the Promises team for review.';
    } catch {
      result.textContent='Couldn’t send this report. Try again.';
      control.disabled=false;
    }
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
    if(!host())body.seat=visitor(room.code).token;
    if(action==='removeListener'||action==='removeGuest') body.listener=listener;
    if(action==='revokeRole'&&!window.confirm('Remove the co-host and invalidate the invitation?'))return;
    if(action==='removeListener'&&!window.confirm('Disconnect this listener from the audio?'))return;
    if(action==='removeGuest'&&!window.confirm('Remove this guest and their response?'))return;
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
      const guests=(data.guests||[]).filter(id=>/^[\da-f-]{36}$/i.test(id));
      target.innerHTML=`<p>${data.accepted?'Co-host active. ':'No active co-host. '}${listeners.length} listening · ${Number(data.waiting)||0} waiting</p>
        ${host()?button(data.locked?'liveUnlock':'liveLock',data.locked?'Reopen to guests':'Lock new admissions','secondary'):''}
        ${guests.length?`<details><summary style="min-height:44px;cursor:pointer">Recent guests</summary>
        ${guests.map(id=>button('liveRemoveGuest','Remove guest '+id.slice(0,6),'secondary',id)).join('')}</details>`:''}
        ${listeners.map(id=>button('liveRemove','Disconnect listener '+id.slice(0,6),'secondary',id)).join('')}
        ${data.onAir?button('liveHalt','Stop audio for everyone','link danger'):''}
        ${!host()&&data.mayEnd?button('liveDelegateEnd','End session for everyone','link danger'):''}`;
    }catch{
      target.textContent='No access. Check the invitation, account and session.';
    }finally{delete panel.dataset.pending;}
  }

  function devicePanel(){
    if(host() && (room.relayAvailable || room.relayActive)){
      return `<details style="margin-top:16px" data-device>
        <summary style="min-height:44px;cursor:pointer">Broadcast from an external encoder</summary>
        <p>Use an Icecast 2 encoder with HTTPS PUT and MP3. Anyone admitted to this room can listen.</p>
        ${room.relayActive?button('liveRelayStop','Stop device relay','secondary'):''}
        ${room.relayAvailable?`<label><input type="checkbox" data-licensed> I have permission to broadcast this audio.</label>
        ${button('liveRelayStart',room.relayActive?'Replace encoder key':'Prepare device','secondary')}`:''}
        <div data-encoder role="status"></div>
      </details>`;
    }
    if(room.playback && !host()){
      return `<section><h2>Device broadcast</h2>${button('liveRelayListen','Listen to broadcast','primary')}
        <audio hidden controls data-broadcast-player style="width:100%"></audio><span data-broadcast-result role="status"></span></section>`;
    }
    return '';
  }
  function playRelay(){
    const player=app.querySelector('[data-broadcast-player]');
    if(!player || !room?.admitted || !room.playback?.startsWith('https://media.mypromises.xyz/v1/'))return;
    audio.stop();
    const result=app.querySelector('[data-broadcast-result]');
    result.textContent='Connecting…';
    const retry=()=>{result.textContent='Waiting for the encoder. Tap Listen to try again.';};
    player.onplaying=()=>{result.textContent='Connected to worship audio.';};
    player.onerror=player.onended=retry;
    player.hidden=false;
    player.src=room.playback;
    player.play().catch(retry);
  }
  async function relay(open){
    const panel=app.querySelector('[data-device]');
    if(!host() || !panel || panel.dataset.pending)return;
    const result=panel.querySelector('[data-encoder]');
    if(open && !panel.querySelector('[data-licensed]')?.checked) {
      result.textContent='Confirm you have permission to broadcast first.';
      return;
    }
    if(open && room.relayActive && !window.confirm('Disconnect this encoder and issue a new key?'))return;
    panel.dataset.pending='true';
    result.textContent='Connecting…';
    try {
      const data=await api('/api/live','POST',{action:open?'openRelay':'closeRelay',code:room.code,...(open?{licensed:true}:{})});
      if (!panel.isConnected || !host())return;
      room.relayActive=open;
      if(!open){show();return;}
      if(!data.url?.startsWith('https://media.mypromises.xyz/v1/'))throw Error('Unexpected device');
      const stop=panel.querySelector('[data-act=liveRelayStop]')?'':button('liveRelayStop','Stop device relay','secondary');
      result.innerHTML=`<p>Connect within 10 minutes. Keep the password private.</p>
        <label>Stream URL<input readonly value="${esc(data.url)}"></label>
        <label>Username<input readonly value="source"></label>
        <label>Password<input readonly autocomplete="off" type="password" data-device-key></label>
        ${button('liveCopyDevice','Copy password','secondary')}${stop}`;
      const key=result.querySelector('[data-device-key]');
      key.value=data.password;
      setTimeout(()=>{key.value='';},600000);
    } catch {result.textContent='This encoder could not be configured. Check your plan and try again.';}
    finally {delete panel.dataset.pending;}
  }
  async function copyDevice(){
    const key=app.querySelector('[data-device-key]');
    if(!key?.value || !host())return message('Prepare a new encoder password.');
    try {await navigator.clipboard.writeText(key.value);notice('Password copied');}
    catch {key.type='text';key.select();message('Copy this privately.');}
  }
  function inspiration(reading){
    if(!host() || !reading)return '';
    const songs=songSuggestions(reading);
    if(!songs.length)return '';
    return `<details style="margin-top:14px"><summary style="min-height:44px;cursor:pointer">Set ideas for ${esc(reading.ref)}</summary>
      <p>Choose your own licensed performances of these songs.</p>
      <ul>${songs.map(song=>`<li>${esc(song.song)} · ${esc(song.artist)}</li>`).join('')}</ul></details>`;
  }

  function show(display=false){
    if(!room)return home();
    pause();
    if(pending(room)) {
      const heading=room.scheduled?'Starting '+esc(startTime(room)):room.locked?'Admissions paused':'You’re in the queue';
      const note=room.scheduled?'This room will open automatically.':room.locked?'Stay here to rejoin when the host opens the room.':
        'You’re number '+Number(room.position)+'. Stay here and we’ll let you in as soon as a place opens.';
      render('live-room',`${bar('Ignite Live','liveBack')}<small>Waiting room</small><h1>${esc(room.title)}</h1>
        <h2>${heading}</h2><p role="status">${note}</p><span role="status" data-live-connection></span>
        ${host()?`<div class="between live-key"><strong>${room.code}</strong>${button('liveCopy','Copy invite','inline')}</div>
          ${inviteQR(inviteUrl(room.code))}${button('liveEnd','Cancel session','link danger')}` : ''}
        <footer>${button('liveBack','Leave waiting room','secondary')}</footer>${status}`);
      schedule();
      return;
    }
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
      render('live-room',`${bar('Ignite Live','liveBack')}
        <small>${host()&&room.admissionRequired?(room.guestLimit===5?'Free · 5 guests':'Pro · Open room'):'In session'}</small><h1>${esc(room.title)}</h1>
        <div class="between live-key"><strong>${room.code}</strong>${button('liveCopy','Copy invite','inline')}</div>
        ${host()?`<details style="margin:12px 0;text-align:center"><summary style="min-height:44px;cursor:pointer;padding-top:8px">Show invite QR code</summary>${inviteQR(inviteUrl(room.code))}</details>`:''}
        ${room.visitor?`<p>Guest ${esc(room.visitor.slice(0,6))}</p>`:''}
        ${devicePanel()}${sound}${inspiration(reading)}${passage}${tally}
        ${host()?`<section class="live-controls">${button('livePresent','Show on screen')}${button('liveEnd','End session','link danger')}</section>`:'<div data-guest-controls>'+guestControls()+'</div>'+reportControls()}
        ${roles()}${status}
        <footer>${host()?'':button('liveSupport','I’d like to follow Jesus','link')}
          ${consolePage?personalLink:button('livePersonal','My check-in','secondary')}
          ${button(consolePage?'liveBack':'today',host()?'Leave room open':'Leave session','link')}</footer>`);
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
    return run(signal=>participant(code,signal,{action:'share',token:vote.token,theme}),data=>{
      vote.theme=theme;
      const controls=app.querySelector('[data-guest-controls]');
      // Keep the player, report form and co-host controls mounted while voting.
      if(data.ended||!controls||(data.admissionRequired&&!data.admitted))return enter(data);
      room={...room,...data};selection=theme;
      controls.innerHTML=guestControls();
      app.querySelector('[data-live-counts]').innerHTML=summary();
      controls.querySelector('[aria-pressed=true],button')?.focus({preventScroll:true});
      if(!data.ended)notice(theme?'Theme shared':'Response removed');
    },'Couldn’t update your response. Try again.');
  }
  function confirmEnd(){
    if(!host())return home();
    pause();
    const scheduled=room.scheduled;
    render('live-confirm',`${bar('Ignite Live','liveRoom')}<h1>${scheduled?'Cancel this session?':'End this session?'}</h1>
      <p>${scheduled?'The invite for '+esc(room.title)+' will stop working.':'Everyone in '+esc(room.title)+' will stop receiving updates.'}</p>
      ${audio.broadcasting()?'<p role="status">Your audio is still broadcasting until the session ends.</p>':''}
      <div class="live-controls">${button('liveClose',scheduled?'Cancel for everyone':'End for everyone')}${button('liveRoom',scheduled?'Keep scheduled':'Keep open','link')}</div>${status}`);
  }
  function close(){
    if(!host())return home();
    return run(()=>api('/api/live','POST',{action:'end',code:room.code}),ended,'Couldn’t end the session. Try again.');
  }
  function ended(){
    if(host())hostCode=null;
    if(room)votes.delete(room.code);
    leave();
    render('live-ended',`${bar('Ignite Live',consolePage?'live':'today')}<h1>This session has ended.</h1>
      <footer>${consolePage?button('live','Back to Console')+personalLink:
        button('livePersonal','My check-in')+button('today','Back to Today','link')}</footer>`);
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
    invite, leave, reset, home, create, updateHostOptions,exitWarning,
    actions:{
      liveDelegate:()=>moderate('delegate'),liveRevoke:()=>moderate('revokeRole'),
      liveRole:()=>moderate('roleInfo'),liveAccept:()=>moderate('acceptRole'),
      liveRemove:id=>moderate('removeListener',id),liveHalt:()=>moderate('haltAudio'),
      liveDelegateEnd:()=>moderate('delegateEnd'),
      liveRelayStart:()=>relay(true),liveRelayStop:()=>relay(false),liveRelayListen:playRelay,liveCopyDevice:copyDevice,
      liveReport:report,liveLock:()=>moderate('lock'),liveUnlock:()=>moderate('unlock'),
      liveRemoveGuest:id=>moderate('removeGuest',id),
      ...audio.actions(()=>room?.code,host,()=>visitor(room.code).token),
      live:()=>home(), liveBack:backToLobby, liveCancelCreate:cancelCreate, liveHost:create, liveSignIn:signIn, liveResume:resume, liveEnd:confirmEnd, liveClose:close,
      liveCopy:copy, liveSelect:choose, liveShare:()=>share(selection),liveWithdraw:()=>share(null),
      livePersonal:check, liveRoom:restoreRoom,livePresent:()=>show(true)
    }
  };
}
