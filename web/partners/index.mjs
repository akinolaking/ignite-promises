export function partnerUI({api,account,render,bar,button,notice,esc,signIn}){
  const params=new URLSearchParams(location.hash.slice(1));
  let code=params.get('partner'),seq=0,refresh,choice=null;
  if(!/^[a-f0-9]{64}$/.test(code))code=null;
  if(code)window.history.replaceState(null,'',location.pathname+location.search);
  const action=(name,label,value='',cls='secondary')=>button(name,label,cls,value);
  const submit=body=>api('/api/partners','POST',body);
  const field=()=>'<label>First name to share<input id="partner-name" autocomplete="given-name" maxlength="50" required></label>';
  const time=value=>esc(new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}));
  const find=()=>document.getElementById('partners');
  function name(){
    const s=document.getElementById('partner-name')?.value.trim();
    if(!s)notice('Enter the name you’d like to share.');
    return s;
  }
  const stop=(r,label)=>action('partnerStop',label,r.linkId,'link danger');
  const block=r=>action('partnerBlock','Block partner',r.linkId,'link danger');
  function verify(r){
    if(Date.parse(r.expiresAt)<=Date.now())return '<p>The confirmation period has expired.</p>';
    return r.owner?'<h2>Is this '+esc(r.name)+'?</h2><p>Ask your friend for their code through a contact you already trust. Names alone can be copied.</p>'+
      '<label>Confirmation code<input autocomplete="off" id="partner-code" spellcheck="false" maxlength="8" autocapitalize="characters"></label>'+
      action('partnerVerify','Confirm this friend',r.linkId,'primary'):
      '<h2>Waiting for '+esc(r.name)+'</h2><p>Give this code to the person you know through a trusted channel. It expires '+time(r.expiresAt)+'. No feelings are shared yet.</p><strong>'+esc(r.verificationCode?.toUpperCase())+'</strong>';
  }
  function replies(r){
    if(!r.moment||!r.feeling)return '';
    const reply=(key,label)=>action('partnerReply',label,[key,r.linkId,r.moment].join(':'));
    const state=r.callState;
    return '<p>Visible until '+time(r.sharedUntil)+'</p>'+
      (r.prayed?'<p>'+(r.owner?'“I’m praying for you.”':'Prayer note sent.')+'</p>':!r.owner?reply('pray','I’m praying for you'):'')+
      (r.asked?'<p>'+(r.owner?'“How are you doing now?”':'Check-in sent.')+'</p>':!r.owner?reply('check','How are you doing now?'):'')+
      (state==='requested'?'<p>'+(r.owner?'Your partner would like to call.':'Call requested.')+'</p>':
       state==='proposed'?'<p>Suggested call · '+time(r.callAt)+'</p>':
       state==='agreed'?'<p>Call agreed · '+time(r.callAt)+'. Use a contact you already trust.</p>':
       state==='declined'?'<p>Call declined.</p>':!r.owner?reply('call','Request a call'):'')+
      ((state==='requested'&&r.owner||state==='proposed'&&!r.owner&&Date.parse(r.callAt)>Date.now())?
        reply('acceptCall','Accept call')+reply('declineCall','Decline call'):'')+
      (state==='requested'&&r.owner&&Date.parse(r.sharedUntil)>Date.now()+3600000?
        reply('reschedule','Suggest an hour from now'):'');
  }
  function mine(r,pro){
    if(r.pending)return '<p>'+(Date.parse(r.expiresAt)>Date.now()?'Your invitation is waiting for a response.':'Your invitation has expired.')+'</p>'+stop(r,'Cancel invitation');
    if(r.unverified)return verify(r)+stop(r,'Wrong person or expired · revoke')+block(r);
    return '<h2>'+esc(r.name)+'</h2><p>'+(r.ghost?(r.seenAt?'Ghost Mode is on. Your partner acknowledged your notice.':'Ghost Mode is on. No acknowledgement yet.'):r.feeling?'Shared · '+esc(r.feeling):'Share a feeling after a new check-in.')+'</p>'+
      replies(r)+(r.weekUntil?'<p>Sharing permission ends '+time(r.weekUntil)+'. You still choose each feeling.</p>'+action('partnerRevoke','Stop seven-day sharing',r.linkId):'')+
      (r.ghost||pro?action('partnerGhost',r.ghost?'Turn off Ghost Mode':'Turn on Ghost Mode',(r.ghost?'visible:':'ghost:')+r.linkId):'')+
      (r.feeling?action('partnerClear','Clear shared feeling',r.linkId):'')+stop(r,'End partnership')+block(r);
  }
  function received(r){
    return (r.unverified?verify(r):
       '<h2>Praying with '+esc(r.name)+'</h2><p>'+esc(r.ghost?'I’m taking some time offline. I’ll reach out when I’m ready.':r.feeling||'Nothing shared yet')+'</p>'+
       (r.ghost&&r.noticeId?(r.seenAt?'<p>Notice acknowledged</p>':action('partnerAck','Acknowledge notice',r.noticeId)):'')+
       replies(r))+stop(r,'Leave partnership')+block(r);
  }
  function paint(data,current,target){
    const {links,blocks=[],quiet}=data,own=links.find(r=>r.owner);
    target.className='fields';
    if(data.consentRequired){
      target.innerHTML='<p>Review the current terms before sharing. You can stop sharing at any time.</p>'+
        links.map(r=>'<h2>'+esc(r.name||'Invitation')+'</h2>'+stop(r,r.pending?'Cancel invitation':'End partnership')+
          (r.pending?'':block(r))).join('')+
        (quiet?'<p>All connections have ended.</p>':action('partnerQuiet','End all connections quietly','','link danger'))+
        action('consent','Review terms');
      return;
    }
    target.innerHTML=(quiet?'<h2>Your quiet space.</h2><p>All connections have ended. Nobody was notified. Nothing will be shared when you return.</p>'+action('partnerReturn','Allow new invitations'):
      (own?mine(own,current.adFree):current.adFree?'<p>Invite a trusted friend. Only a feeling you choose or a Ghost Mode notice appears in their app.</p>'+field()+action('partnerInvite','Create private link','','primary'):
      '<p>Accepting an invitation is free. Pro members can invite a prayer partner and use Ghost Mode.</p>'+action('subscription','Explore Pro'))+
      links.filter(r=>!r.owner).map(received).join('')+
      action('partnerQuiet','End all connections quietly','','link danger'))+
      (blocks.length?'<h2>Blocked partners</h2>'+blocks.map(b=>action('partnerUnblock','Unblock '+esc(b.label),b.id)).join(''):'')+action('partners','Refresh');
  }
  async function home(){
    clearTimeout(refresh);choice=null;
    const current=account(),stamp=++seq;
    if(!current.userId||current.suspended){
      render('partners',bar('Prayer partner','you')+'<h1>Walk together.</h1><p>Sign in to accept this invitation.</p>'+action('partnerSignIn','Sign in'));
      return;
    }
    if(code){
      render('partners',bar('Invitation','you')+'<h1>Be a prayer partner.</h1><p>Accept only if you know the sender. They’ll see your chosen name and need your confirmation code before sharing.</p><section class="fields">'+field()+action('partnerAccept','Accept invitation','','primary')+action('partnerDecline','Decline')+'</section>');
      return;
    }
    render('partners',bar('Prayer partner','you')+'<h1>Pray together.</h1><div id="partners" aria-live="polite">Checking invitations…</div>');
    const target=find();
    let last='';
    async function reload(){
      if(!target?.isConnected||stamp!==seq)return;
      try{
        const data=await api('/api/partners');
        if(!target.isConnected||account()!==current||stamp!==seq)return;
        const key=JSON.stringify(data);
        if(key!==last){
          const fields=['partner-name','partner-code'].map(id=>document.getElementById(id)).filter(Boolean);
          const oldTarget=target.querySelector('[data-act="partnerVerify"]')?.dataset.value;
          paint(data,current,target);
          for(const input of fields) {
            const replacement=document.getElementById(input.id);
            if(replacement&&(input.id!=='partner-code'||oldTarget===target.querySelector('[data-act="partnerVerify"]')?.dataset.value))
              replacement.value=input.value;
          }
          last=key;
        }
        if(data.links.length)refresh=setTimeout(reload,12000);
      }catch{if(target.isConnected&&stamp===seq)target.innerHTML='<p>Couldn’t load invitations.</p>'+action('partners','Try again');}
    }
    await reload();
  }
  document.addEventListener('visibilitychange',()=>{
    const target=find();
    if(!target)return;
    if(document.hidden&&target.hasAttribute('aria-live')&&!target.querySelector('#partner-link')){
      clearTimeout(refresh);seq++;target.hidden=true;
    }else if(!document.hidden&&target.hidden)home();
  });
  async function update(action,id,question,extra={}) {
    if(question&&!window.confirm(question))return;
    const node=find();
    try{await submit({action,...(id?{id}:{}),...extra});}
    catch{if(node?.isConnected)notice(action==='verify'?'Check the code and invitation expiry.':'Refresh your partnerships and try again.');return;}
    if(node?.isConnected)await home();
  }
  const actions={partners:home,partnerSignIn:signIn,
    async partnerInvite(){
      const label=name();if(!label)return;
      const node=find();
      const data=await submit({action:'invite',name:label});
      if(!node?.isConnected||!/^[a-f0-9]{64}$/.test(data.token))return;
      clearTimeout(refresh);seq++;
      const url=new URL('/Promises.html',location.origin);url.hash='partner='+data.token;
      node.innerHTML='<p>Send this one-time link privately. It expires in 24 hours. Refresh once your friend accepts.</p><input readonly aria-label="Invitation link" id="partner-link">'+action('partnerCopy','Copy link','','primary')+action('partners','Refresh')+action('partnerStop','Cancel invitation',data.linkId);
      node.querySelector('input').value=url.href;
    },
    async partnerCopy(){
      const input=document.getElementById('partner-link');
      try {await navigator.clipboard.writeText(input.value);notice('Link copied');}catch{input.select();notice('Select and copy this private link.');}
    },
    async partnerAccept(){const label=name();if(!label)return;try{await submit({action:'accept',token:code,name:label});code=null;await home();}catch{notice('Check quiet mode or ask for a new invitation.');}},
    async partnerDecline(){await submit({action:'decline',token:code});code=null;await home();notice('Invitation closed');},
    partnerVerify(id){
      const code=document.getElementById('partner-code')?.value.trim();
      if(!/^[a-f0-9]{8}$/i.test(code))return notice('Enter the eight-character code.');
      return update('verify',id,null,{code});
    },
    partnerStop:id=>update('stop',id,'Stop sharing and clear the shared status?'),
    partnerQuiet:()=>update('quiet',null,'End all links, feelings and call requests without sending a notice? Friends may notice the connection is gone.'),
    partnerReturn:()=>update('return',null,'Allow invitations again? Your previous links stay closed.'),
    partnerClear:id=>update('clear',id),
    partnerRevoke:id=>update('revoke',id,'Remove the shared feeling and stop seven-day sharing?'),
    partnerBlock:id=>update('block',id,'End partnerships in both directions and block future invitations from this account?'),
    partnerUnblock:id=>update('unblock',id,'Allow new invitations? Nothing will be shared until you agree.'),
    partnerAck:id=>update('ack',id,'Tell your partner that you’ve read their notice?'),
    partnerGhost(value){
      const [action,id]=value.split(':');
      return update(action,id,action==='ghost'?'Let your partner know in Promises that you’re taking time away? Shared feelings and call requests will be cleared.':'');
    },
    partnerReply(value){
      const [act,id,moment]=value.split(':');
      const question={pray:'Send “I’m praying for you”?',check:'Send “How are you doing now?”',call:'Ask for a call? No phone number will be shared.',acceptCall:'Agree to a call using your existing contact details?',declineCall:'Decline the call?',reschedule:'Suggest a call in one hour?'}[act];
      return update(act,id,question,{moment,...(act==='reschedule'?{at:Date.now()+3600000}:{})});
    },
    async partnerApprove(scope){
      if(!choice||!document.getElementById('partner-share')||choice.current!==account())return;
      const approved=choice;
      const {id,moodId,confirmedAt}=approved;
      const data={id,moodId,confirmedAt,scope};
      try {
        const result=await submit({action:'prepare',...data});
        if(choice!==approved||choice.current!==account()||!document.getElementById('partner-share'))return;
        await submit({action:'share',...data,token:result.token});
        choice=null;await home();notice('Feeling shared');
      }catch{notice('Check your connection and refresh your partners. A new check-in may be needed.');}
    }
  };
  return {actions,home,get invited(){return Boolean(code)},reset(){clearTimeout(refresh);seq++;code=null;choice=null;},
    async share(media){
      if(media?.reopened||!media?.confirmedAt||Date.now()-media.confirmedAt>900000)return notice('Share from a new check-in.');
      const current=account(),source=document.querySelector('[data-act="shareFeeling"]');
      const {links,consentRequired}=await api('/api/partners');
      if(!source?.isConnected||current!==account())return;
      if(consentRequired)return home();
      const row=links.find(r=>r.owner&&!r.pending&&!r.unverified);
      if(!row||row.ghost)return home();
      choice={current,id:row.linkId,moodId:media.id,confirmedAt:media.confirmedAt};
      render('partners',bar('Share a feeling','reading')+'<h1>Share “'+esc(media.label)+'” with '+esc(row.name)+'?</h1>'+
        '<section class="fields" id="partner-share"><p>Only this feeling is visible for up to 24 hours. Your words, notes and recordings stay with you.</p>'+
        (row.weekUntil?'<p>Sharing permission ends '+time(row.weekUntil)+'.</p>'+action('partnerApprove','Share this feeling','continue','primary'):
          action('partnerApprove','Share only this feeling','once','primary')+'<p>For seven days, choose each new feeling separately. Skip any entry or stop at any time.</p>'+action('partnerApprove','Agree and share for 7 days','week'))+
        action('reading','Skip this check-in')+action('partners','Manage partners','','link')+'</section>');
    }};
}
