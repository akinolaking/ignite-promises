import { worshipAudio, playbackMonitor } from './audio.mjs';
import {browserRelayTarget,relayMount} from '../../modules/live/index.mjs';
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
  let relayRenewRetries=0,relayRenewPending=null,relayUsed=new Set();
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
  // The QR code and link identify a gathering. A private pass is shared
  // separately, never projected, put into history or written to storage.
  const passes=new Map();
  const freshPass=()=>freshKey().replaceAll('-','').slice(0,12);
  function passPanel(){
    if(!host()||!room.restricted)return '';
    const pass=passes.get(room.code);
    const display=pass&&Date.parse(room.passUntil)>Date.now();
    return `<details style="margin:12px 0">
      <summary style="min-height:44px;cursor:pointer">Private access pass</summary>
      <p>Send this separately. The pass lets a guest request a place. You choose who enters.</p>
      ${display?`<label>Access pass<input readonly value="${esc(pass)}"></label>
        ${button('liveCopyPass','Copy access pass','secondary')}`:''}
      <p>Valid until ${esc(new Date(room.passUntil).toLocaleString())}. Replacing a pass clears pending requests. Guests inside can stay.</p>
      ${button('liveRotate','Replace pass','link')}
    </details>`;
  }
  async function rotatePass(){
    if(!host()||!room.restricted||!window.confirm('Cancel waiting requests and issue a new pass?'))return;
    const code=room.code,pass=freshPass(),node=app.querySelector('[data-act=liveRotate]');
    if(!node||node.disabled||app.querySelector('[data-moderation]')?.dataset.pending)return;
    cancelAdmissions();
    node.disabled=true;
    try {
      const data=await api('/api/live','POST',{action:'rotatePass',code,pass});
      if(!node.isConnected||!host()||room.code!==code)return;
      room.passUntil=data.until;passes.set(code,pass);
      const previous=node.closest('details');
      previous.outerHTML=passPanel();
      app.querySelector('[data-act=liveRotate]').closest('details').open=true;
      const requests=app.querySelector('[data-requests]');
      if(requests){
        requests.replaceChildren();
        delete requests.dataset.seats;
        app.querySelector('[data-admission-count]').textContent='No guests waiting for approval.';
      }
      notice('New pass ready');
    }catch{message('Couldn’t replace the pass. Check your connection.');}
    finally{node.disabled=false;}
  }
  async function copyPass(){
    if(!host()||!passes.has(room.code))return;
    if(Date.parse(room.passUntil)<=Date.now())return message('This pass expired. Replace it to invite guests.');
    try{await navigator.clipboard.writeText(passes.get(room.code));notice('Access pass copied');}
    catch{message('Select the pass and copy it directly.');}
  }
  function submitPass(){
    if(!room?.needsPass)return;
    const pass=app.querySelector('[data-pass-entry]').value.trim().replace(/[ -]/g,'').toLowerCase();
    if(!/^[a-f0-9]{12}$/.test(pass))return message('Enter the 12 characters from the host.');
    const code=room.code;
    run(signal=>participant(code,signal,{action:'join',token:visitor(code).token,pass}),data=>{
      if(data.needsPass)return message('Check the pass or ask the host for a new one.');
      enter(data);
    },'Couldn’t request a place. Try again.');
  }
  async function myRooms(){
    const box=app.querySelector('[data-my-rooms]');
    if(!canHost()||!box)return;
    box.textContent='Loading…';
    try{
      const data=await api('/api/live','POST',{action:'rooms'});
      if(!box.isConnected||!canHost())return;
      box.innerHTML=data.rooms.length?data.rooms.map(r=>{
        const when=r.startsAt?esc(startTime(r)):'Started immediately';
        const title=esc(r.title);
        return r.endedAt?`<p><strong>${title}</strong> · Ended</p>
          <em>${Number(r.released)} visits · ${Number(r.played)} playback starts reported</em>`:
          `<p>${when} · ${r.restricted?'Private':'Open'}</p>`+
          button('liveResume',title+' · '+esc(r.code),'secondary',r.code);
      }).join(''):'No recent gatherings.';
    }catch{box.textContent='Couldn’t load gatherings. Please try again.';}
  }
  function passageMarkup(){
    const reading=room.passage??moods.find(m=>m.id===room.moodId);
    return (reading?`<blockquote class="live-verse">${esc(reading.verse)}<cite>${esc(reading.ref)} · ${esc(room.passage?.version||'WEB')}${room.passage?.attribution?' · '+esc(room.passage.attribution):''}</cite></blockquote>`:'')+
      (room.caption?`<p style="overflow-wrap:anywhere;margin:12px 0;font-size:1.12em">${esc(room.caption)}</p>`:'');
  }
  function updateCues(){
    for(const node of app.querySelectorAll('[data-live-cue]'))node.innerHTML=passageMarkup();
    const ideas=app.querySelector('[data-live-ideas]');
    if(ideas)ideas.innerHTML=inspiration(moods.find(m=>m.id===room.moodId));
  }
  function cuePanel(){
    return `<details class="fields" data-cueroom style="margin-top:14px">
      <summary style="min-height:44px;cursor:pointer">Lead a reading or prayer</summary>
      <div data-live-suggestion>${groupSuggestion()}</div>
      <label>Shared Scripture<select data-live-reading><option value="">No shared verse</option>
        ${room.passage?`<option value="${esc(room.passage.id)}" selected>${esc(room.passage.ref)} · ${esc(room.passage.version)}</option>`:''}
        ${moods.map(m=>`<option value="${m.id}" ${m.id===room.moodId?'selected':''}>${esc(m.ref)}</option>`).join('')}</select></label>
      <label>Live caption or prayer<input data-live-caption maxlength="240" autocomplete="off" value="${esc(room.caption||'')}"></label>
      <p>Everyone in the room can read this. Leave out personal details.</p>
      ${button('liveCue','Share with everyone','secondary')}
      ${button('liveClearCue','Clear reading and caption','link')}
      <p data-cue-result role="status"></p>
    </details>`;
  }
  const suggestions={
    peace:['peaceful','Lord, steady our minds as we turn to you. Give us the peace to listen and the patience to care for one another. Amen.'],
    hope:['hopeful','Father, fill us with hope through your Spirit. As we wait for answers, teach us to encourage one another and trust you today. Amen.'],
    comfort:['sad','Jesus, be near to those who are grieving. Help us listen without rushing and offer practical care to people carrying a loss. Amen.'],
    strength:['worried','Father, give us strength for today. Help us find refuge in you and stand alongside one another when the road is difficult. Amen.'],
    gratitude:['grateful','Father, thank you for the kindness we have received. Open our eyes to someone we can serve with the same generosity today. Amen.'],
    guidance:['lost','Lord, help us understand your word and recognise the next faithful step. Give us wisdom to act with courage, humility and love. Amen.']
  };
  function currentTheme(){
    return Object.keys(suggestions).filter(k=>room.counts?.[k]>=3&&room.counts[k]<=room.total)
      .sort((a,b)=>room.counts[b]-room.counts[a])[0];
  }
  function groupSuggestion(){
    const theme=currentTheme();
    if(!theme)return '';
    const reading=moods.find(m=>m.id===suggestions[theme][0]);
    return '<p>Shared theme · '+themes[theme]+'</p>'+
      button('liveDraftCue','Preview '+esc(reading.ref)+' and a prayer','secondary',theme);
  }
  function draftCue(theme){
    if(!room||theme!==currentTheme())return message('The shared themes have changed. Try again.');
    const box=app.querySelector('[data-cueroom]');
    if(!box)return;
    const caption=box.querySelector('[data-live-caption]');
    if(caption.value&&caption.value!==room.caption&&!window.confirm('Replace your draft?'))return;
    box.querySelector('select').value=suggestions[theme][0];
    caption.value=suggestions[theme][1];
    caption.focus();
    box.querySelector('[data-cue-result]').textContent='Preview only. Edit before sharing.';
  }
  async function postCue(clear=false){
    const box=app.querySelector('[data-cueroom]');
    if(!box||box.dataset.pending||!room||!canHost())return;
    const caption=clear?null:box.querySelector('[data-live-caption]').value.trim()||null;
    const moodId=clear?null:box.querySelector('select').value||null;
    const result=box.querySelector('[data-cue-result]');
    if(caption&&/[\p{Cc}\p{Cf}<>]/u.test(caption)){result.textContent='Use plain text only.';return;}
    box.dataset.pending='true';result.textContent='Sending…';
    try{
      const response=await api('/api/live','POST',{action:'cue',code:room.code,moodId,caption,...(host()?{}:{seat:visitor(room.code).token})});
      if(!box.isConnected||!room)return;
      room.moodId=moodId;room.caption=caption;room.passage=response.passage??null;
      updateCues();
      if(clear){box.querySelector('select').value='';box.querySelector('[data-live-caption]').value='';}
      result.textContent=clear?'Cleared.':'Shared with the room.';
    }catch{result.textContent='Couldn’t share. Check your access and try again.';}
    finally{delete box.dataset.pending;}
  }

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
    cancelAdmissions();
    clearTimeout(timer);
    task?.abort();
    task=null;
  }
  let relayStats,outputChanged;
  function stopPlayer(){
    relayRenewPending=null;
    if(outputChanged)navigator.mediaDevices?.removeEventListener?.('devicechange',outputChanged);
    relayStats?.close();relayStats=null;outputChanged=null;
    const player=app.querySelector('[data-broadcast-player]');
    if (player?.hasAttribute('src')) {
      player.onplaying=player.onended=player.onerror=null;player.pause();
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
    votes.clear();passes.clear();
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
      ${button('liveMyRooms','Your recent gatherings','link')}
      <div data-my-rooms aria-live="polite"></div>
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
      app.querySelector('#live-start')?.value||app.querySelector('#live-passage')?.value||app.querySelector('#live-host-label')?.value||app.querySelector('#live-restricted')?.checked);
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
        <label>Host display name · optional<input id="live-host-label" autocomplete="off" maxlength="48" placeholder="Your name or ministry"></label>
        <label class="between">Require a private pass and my approval<input id="live-restricted" type="checkbox"></label>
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
      const hostLabel=app.querySelector('#live-host-label').value.trim();
      const restricted=app.querySelector('#live-restricted').checked;
      if(/[\p{Cc}\p{Cf}<>]/u.test(hostLabel))return message('Choose a plain display name.');
      if((pendingCreate?.hostLabel||'')!==hostLabel || !!pendingCreate?.pass!==restricted || pendingCreate?.title!==title || pendingCreate?.moodId!==moodId || pendingCreate?.startsAt!==startsAt){
        pendingCreate={action:'create',title,moodId,requestId:freshKey(),...(restricted?{pass:freshPass()}:{}),...(hostLabel?{hostLabel}:{}),...(startsAt?{startsAt}:{})};
      }
      run(()=>api('/api/live','POST',pendingCreate),data=>{
        if(data.restricted&&pendingCreate.pass)passes.set(data.code,pendingCreate.pass);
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
    if(inRoom()&&!room.needsPass&&!document.hidden&&!task)timer=setTimeout(poll,refreshInterval);
  }
  async function poll(){
    if(!inRoom()||room.needsPass||document.hidden||task)return;
    const work=task=new AbortController();
    try{
      const data=room.admissionRequired
        ? (host()?await api('/api/live','POST',{action:'resume',code:room.code}):await renew(room.code,work.signal))
        : await participant(room.code,work.signal);
      if(task!==work)return;
      if(data.ended)return ended();
      if (data.code!==room.code) throw Error('Unexpected session');
      if (room.pendingApproval!==data.pendingApproval || room.needsPass!==data.needsPass || !!pending(room)!==!!pending(data) || room.position!==data.position || (!host() && room.locked!==data.locked)) {
        if (pending(data)) audio.stop();
        return enter(data);
      }
      if (room.playback?.split('?')[0]!==data.playback?.split('?')[0] || room.relayActive!==data.relayActive){
        stopPlayer();
        return enter(data);
      }
      const cueChanged=room.caption!==data.caption||room.moodId!==data.moodId;
      const previousTheme=currentTheme();
      room=data;
      if(relayRenewPending&&room.admitted&&!document.hidden){
        const pending=relayRenewPending;
        if(room.code===pending.code&&room.relayResume===true&&room.playback&&!relayUsed.has(room.playback)){
          relayRenewRetries++;playRelay(true);
        }else if(++pending.polls>=3)relayRenewPending=null;
      }
      refreshAdmissions();
      if(cueChanged)updateCues();
      const suggestion=app.querySelector('[data-live-suggestion]');
      if(suggestion&&previousTheme!==currentTheme())suggestion.innerHTML=groupSuggestion();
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
      if(room?.relayResume===true)stopPlayer();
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
        <label><input type="checkbox" data-cue-permission> Allow this co-host to update the reading and caption</label>
        <p>One co-host can disconnect listeners and stop audio. Creating a new code replaces any existing co-host.</p>
        <label>Invite a signed-in guest<select data-delegate-seat><option value="">Refresh to choose a guest</option></select></label>
        ${button('liveDelegate','Create co-host code','secondary')}
        <div data-invitation></div>${button('liveRevoke','Revoke co-host access','link')}`:
        `<label>One-time invitation<input data-role-code autocomplete="off" maxlength="36" spellcheck="false"></label>
        ${button('liveAccept','Accept role','secondary')}`}
      ${button('liveRole','Refresh moderation controls','link')}
      <div data-role-state role="status"></div>
    </details>`;
  }
  // The protected host gets one read on entry and one per existing visible
  // room poll. A stale read must never undo an admission or pass rotation.
  let admissionsRead;
  function cancelAdmissions(){
    admissionsRead?.abort();
    admissionsRead=null;
  }
  async function refreshAdmissions(){
    if(!host()||!room.restricted||document.hidden||admissionsRead)return;
    const panel=app.querySelector('[data-moderation]');
    if(!panel||panel.dataset.pending||!app.querySelector('[data-requests]')||app.querySelector('[data-act=liveRotate]')?.disabled)return;
    const read=admissionsRead=new AbortController(), code=room.code;
    const current=()=>admissionsRead===read&&panel.isConnected&&host()&&room.code===code&&!document.hidden;
    try{
      const data=await api('/api/live','POST',{action:'roleInfo',code},read.signal);
      if(current()&&(!data.code||data.code===code))showModeration(panel,data,true);
    }catch{
      if(current())app.querySelector('[data-admission-count]').textContent='Couldn’t update waiting guests. Retrying…';
    }finally{if(admissionsRead===read)admissionsRead=null;}
  }
  function showModeration(panel,data,background=false){
    const target=panel.querySelector('[data-role-state]');
    const listeners=(data.listeners||[]).filter(id=>/^[\da-f-]{36}$/i.test(id));
    const guests=(data.guests||[]).filter(id=>/^[\da-f-]{36}$/i.test(id));
    const requests=(data.pending||[]).filter(id=>/^[\da-f-]{36}$/i.test(id)).slice(0,50);
    const select=panel.querySelector('[data-delegate-seat]');
    if(select&&select.dataset.guests!==guests.join()){
      const chosen=select.value;
      select.innerHTML='<option value="">Choose a guest</option>'+guests.map(id=>'<option value="'+id+'">Guest '+id.slice(0,6)+'</option>').join('');
      if(guests.includes(chosen))select.value=chosen;
      select.dataset.guests=guests.join();
    }
    const q=data.quality;
    const box=app.querySelector('[data-requests]');
    const present=Number(q?.present??guests.length),waiting=Number(data.waiting)||0;
    if(box&&host()){
      const count=app.querySelector('[data-admission-count]');
      // Approval authorises the next guest heartbeat. Count the guest as
      // present only after the server confirms that they have a seat.
      const approved=Math.max(0,waiting-requests.length);
      const capped=requests.length===50&&approved>0;
      const label=present+' present · '+(capped?'Showing the first 50 of '+waiting+' waiting':requests.length+' awaiting approval')+
        (approved&&!capped?' · '+approved+' approved, waiting to enter':'')+(data.locked?' · Admissions paused':'');
      if(count.textContent!==label)count.textContent=label;
      const seats=[!!data.locked,...requests].join();
      if(box.dataset.seats!==seats){
        const focused=box.contains(document.activeElement)?document.activeElement:null;
        box.dataset.seats=seats;
        box.innerHTML=requests.length?
          '<p>Check each guest number before admitting them.</p>'+
          (data.locked?button('liveUnlock','Reopen to guests','secondary'):'')+
          requests.map(id=>{
            const guest='Guest '+id.slice(0,6);
            return '<p>'+guest+'</p><div class="pair">'+
              button('liveAdmit','Admit','primary',id,'aria-label="Admit '+guest+'"'+(data.locked?' disabled':''))+
              button('liveRemoveGuest','Decline','secondary',id,'aria-label="Decline '+guest+'"')+'</div>';
          }).join(''):'';
        // Never move keyboard focus from one guest's action to another.
        if(focused){
          const same=[...box.querySelectorAll('button')].find(b=>!b.disabled&&b.dataset.act===focused.dataset.act&&b.dataset.value===focused.dataset.value);
          (same||count).focus({preventScroll:true});
        }
      }
    }
    // No background replacement of an active moderator control.
    if(background&&target.contains(document.activeElement))return;
    const html=`<p>${data.accepted?'Co-host active. ':'No active co-host. '}${present} present · ${waiting} waiting to enter</p>
      ${q?`<details><summary style="cursor:pointer;min-height:44px">Audio quality</summary>
        <p>${listeners.length} direct seats · ${Number(q.waitingAudio)} in audio queue</p>
        <p>${Number(q.started)} playback starts reported · ${Number(q.withinFive)} within five seconds</p>
        <p>${Number(q.stalls)} stalls · ${(Number(q.stalled)/1000).toFixed(1)} s stalled · ${Number(q.loss)} lost packets · ${Number(q.reconnects)} reconnects</p>
        <em>Current guest reports only. Playback does not confirm someone heard the audio.</em></details>`:''}
      ${!host()&&data.mayCue?cuePanel():''}
      ${host()?button(data.locked?'liveUnlock':'liveLock',data.locked?'Reopen to guests':'Lock new admissions','secondary'):''}
      ${guests.length?`<details><summary style="min-height:44px;cursor:pointer">Recent guests</summary>
      ${guests.map(id=>button('liveRemoveGuest','Remove guest '+id.slice(0,6),'secondary',id)).join('')}</details>`:''}
      ${listeners.map(id=>button('liveRemove','Disconnect listener '+id.slice(0,6),'secondary',id)).join('')}
      ${data.onAir?button('liveHalt','Stop audio for everyone','link danger'):''}
      ${!host()&&data.mayEnd?button('liveDelegateEnd','End session for everyone','link danger'):''}`;
    if(background&&target.lastRoster===html)return;
    const open=[...target.querySelectorAll('details[open]')].map(node=>node.querySelector('summary').textContent);
    target.innerHTML=html;
    target.lastRoster=html;
    for(const node of target.querySelectorAll('details')){
      if(open.includes(node.querySelector('summary').textContent))node.open=true;
    }
  }
  async function moderate(action,listener){
    const panel=app.querySelector('[data-moderation]');
    if (!panel || !room || !canHost() || panel.dataset.pending || app.querySelector('[data-act=liveRotate]')?.disabled) return;
    const target=panel.querySelector('[data-role-state]');
    const invite=panel.querySelector('[data-invitation]');
    const body={action,code:room.code};
    if(action==='delegate'){
      body.listener=panel.querySelector('[data-delegate-seat]').value;
      if(!body.listener){target.textContent='Refresh the guest list and choose a guest first.';return;}
      body.mayCue=panel.querySelector('[data-cue-permission]').checked;
      body.token=freshKey();
      body.mayEnd=panel.querySelector('[data-end-permission]').checked;
    }
    if(action==='acceptRole') body.token=panel.querySelector('[data-role-code]').value.trim();
    if(!host())body.seat=visitor(room.code).token;
    if(action==='removeListener'||action==='removeGuest'||action==='approveGuest') body.listener=listener;
    if(action==='revokeRole'&&!window.confirm('Remove the co-host and invalidate the invitation?'))return;
    if(action==='removeListener'&&!window.confirm('Disconnect this listener from the audio?'))return;
    const decision=action==='approveGuest'||(action==='removeGuest'&&[...app.querySelectorAll('[data-requests] button')].some(b=>b.dataset.value===listener));
    if(action==='removeGuest'&&!window.confirm(decision?'Decline this request to join?':'Remove this guest and their response?'))return;
    if(action==='delegateEnd'&&!window.confirm('End this session for everyone?'))return;
    cancelAdmissions();
    panel.dataset.pending='true';
    const status=decision&&app.querySelector('[data-admission-count]');
    if(status)status.textContent=action==='approveGuest'?'Approving this guest…':'Declining this request…';
    else {
      delete target.lastRoster;
      target.textContent='Checking access…';
    }
    try{
      const data=await api('/api/live','POST',body);
      if(!panel.isConnected)return;
      if(data.ended)return ended();
      if(action==='delegate'){
        invite.innerHTML=`<label>Single-use code · expires in 10 minutes<input readonly value="${esc(body.token)}"></label>
          <em>Send this privately with the session code. Ask the signed-in guest to stay in this tab and open Co-host controls.</em>`;
        invite.querySelector('input').select();
        target.textContent='Invitation ready for guest '+body.listener.slice(0,6)+'.';
        return;
      }
      if(action==='revokeRole'){
        invite.textContent='';
        target.textContent='Co-host access removed.';
        return;
      }
      if(action==='acceptRole')panel.querySelector('[data-role-code]').value='';
      if(data.accepted&&invite)invite.textContent='';
      showModeration(panel,data);
    }catch{
      if(status)status.textContent='Couldn’t update this request. Check your connection and the guest number.';
      else target.textContent='No access. Check the invitation, account and session.';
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
  function playRelay(renewing=false){
    const player=app.querySelector('[data-broadcast-player]');
    if(!player || !room?.admitted || !relayMount(room.playback,room.code,'listen',browserRelayTarget(window.location.hostname)))return;
    audio.stop();stopPlayer();
    if(!renewing){relayRenewRetries=0;relayUsed=new Set();}
    relayUsed.add(room.playback);
    const result=app.querySelector('[data-broadcast-result]');
    relayStats=playbackMonitor(player,room.code,visitor(room.code).token,Date.now());
    outputChanged=()=>{player.pause();result.textContent='Output changed. Check your headphones before resuming.';};
    navigator.mediaDevices?.addEventListener?.('devicechange',outputChanged);
    result.textContent='Connecting…';
    const issuedPlayback=room.playback;
    const retry=()=>{
      if(!player.hasAttribute('src')||player.src!==issuedPlayback)return;
      const previous=player.src,code=room?.code;
      const canRenew=['ignite-promises-testing.vercel.app','app.mypromises.xyz','live.mypromises.xyz','mypromises.xyz'].includes(window.location.hostname)&&room?.relayResume===true&&room.admitted&&!document.hidden&&relayRenewRetries<3;
      stopPlayer();
      result.textContent=canRenew?'Waiting for a fresh audio ticket…':'Waiting for the encoder. Tap Listen to try again.';
      if(canRenew)relayRenewPending={previous,code,polls:0};
    };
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
      if(!relayMount(data.url,room.code,'publish',browserRelayTarget(window.location.hostname)))throw Error('Unexpected device');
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
    audio.route();
    if(!room)return home();
    pause();
    if(pending(room)) {
      if(room.needsPass||room.pendingApproval){
        render('live-room',`${bar('Ignite Live','liveBack')}<small>Private gathering</small>
          ${room.needsPass?`<h1>Request a place.</h1><label>Access pass<input data-pass-entry type="password" maxlength="16" autocomplete="off"></label>
          <p>Ask the host for the separate 12-character pass.</p>
          ${button('liveSubmitPass','Request entry','primary')}`:
          `<h1>Waiting for the host.</h1><p>Tell the host your guest number · ${esc(room.visitor.slice(0,6))}</p><p>Stay here while they review your request.</p>`}
          <span role="status" data-live-connection></span>${status}
          ${button('liveBack','Leave waiting room','secondary')}`);
        schedule();return;
      }
      const heading=room.scheduled?'Starting '+esc(startTime(room)):room.locked?'Admissions paused':'You’re in the queue';
      const note=room.scheduled?'This room will open automatically.':room.locked?'Stay here to rejoin when the host opens the room.':
        'You’re number '+Number(room.position)+'. Stay here and we’ll let you in as soon as a place opens.';
      render('live-room',`${bar('Ignite Live','liveBack')}<small>Waiting room</small><h1>${esc(room.title)}</h1>
        <h2>${heading}</h2><p role="status">${note}</p><span role="status" data-live-connection></span>
        ${host()?`<div class="between live-key"><strong>${room.code}</strong>${button('liveCopy','Copy invite','inline')}</div>
          ${inviteQR(inviteUrl(room.code))}${passPanel()}${button('liveEnd','Cancel session','link danger')}` : ''}
        <footer>${button('liveBack','Leave waiting room','secondary')}</footer>${status}`);
      schedule();
      return;
    }
    const reading=moods.find(m=>m.id===room.moodId);
    const passage=`<div data-live-cue aria-live="polite">${passageMarkup()}</div>`;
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
        <small>${host()&&room.admissionRequired?(room.guestLimit===5?'Free · 5 guests':'Pro · Host'):'In session'}</small><h1>${esc(room.title)}</h1>
        ${host()&&room.restricted?`<section aria-label="Guest admission">
          <p data-admission-count role="status" aria-atomic="true" tabindex="-1">Checking for guests…</p>
          <div data-requests></div>
        </section>`:''}
        <div class="between live-key"><strong>${room.code}</strong>${button('liveCopy','Copy invite','inline')}</div>
        ${host()?`<details style="margin:12px 0;text-align:center"><summary style="min-height:44px;cursor:pointer;padding-top:8px">Show invite QR code</summary>${inviteQR(inviteUrl(room.code))}</details>`:''}
        ${room.admissionRequired?`<p>${room.hostLabel?'Hosted by '+esc(room.hostLabel)+' · ':''}${room.restricted?'Host approval required':'Open by code'}</p>`:''}
        ${passPanel()}
        ${room.visitor?`<p>Guest ${esc(room.visitor.slice(0,6))}</p>`:''}
        ${passage}${devicePanel()}${sound}
        ${host()?`<div data-live-ideas>${inspiration(reading)}</div>${cuePanel()}`:''}${tally}
        ${host()?`<section class="live-controls">${button('livePresent','Show on screen')}${button('liveEnd','End session','link danger')}</section>`:'<div data-guest-controls>'+guestControls()+'</div>'+reportControls()}
        ${roles()}${status}
        <footer>${host()?'':button('liveSupport','I’d like to follow Jesus','link')}
          ${consolePage?personalLink:button('livePersonal','My check-in','secondary')}
          ${button(consolePage?'liveBack':'today',host()?'Leave room open':'Leave session','link')}</footer>`);
      audio.mount();
      refreshAdmissions();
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
    audio.route();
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
    if(room){votes.delete(room.code);passes.delete(room.code);}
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
      liveMyRooms:myRooms,liveRotate:rotatePass,liveSubmitPass:submitPass,liveCopyPass:copyPass,
      liveCue:()=>postCue(),liveClearCue:()=>postCue(true),liveDraftCue:draftCue,
      liveAdmit:id=>moderate('approveGuest',id),
      liveDelegate:()=>moderate('delegate'),liveRevoke:()=>moderate('revokeRole'),
      liveRole:()=>moderate('roleInfo'),liveAccept:()=>moderate('acceptRole'),
      liveRemove:id=>moderate('removeListener',id),liveHalt:()=>moderate('haltAudio'),
      liveDelegateEnd:()=>moderate('delegateEnd'),
      liveRelayStart:()=>relay(true),liveRelayStop:()=>relay(false),liveRelayListen:()=>playRelay(),liveCopyDevice:copyDevice,
      liveReport:report,liveLock:()=>moderate('lock'),liveUnlock:()=>moderate('unlock'),
      liveRemoveGuest:id=>moderate('removeGuest',id),
      ...audio.actions(()=>room?.code,host,()=>visitor(room.code).token,stopPlayer),
      live:()=>home(), liveBack:backToLobby, liveCancelCreate:cancelCreate, liveHost:create, liveSignIn:signIn, liveResume:resume, liveEnd:confirmEnd, liveClose:close,
      liveCopy:copy, liveSelect:choose, liveShare:()=>share(selection),liveWithdraw:()=>share(null),
      livePersonal:check, liveRoom:restoreRoom,livePresent:()=>show(true)
    }
  };
}
