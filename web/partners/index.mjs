export function partnerUI({api,account,render,bar,button,notice,esc,signIn}){
  const params=new URLSearchParams(location.hash.slice(1));
  let code=params.get('partner'),seq=0;
  if(!/^[a-f0-9]{64}$/.test(code))code=null;
  if(code)window.history.replaceState(null,'',location.pathname+location.search);
  const action=(name,label,value='',cls='secondary')=>button(name,label,cls,value);
  const submit=body=>api('/api/partners','POST',body);
  const field=()=>'<label>First name to share<input id="partner-name" autocomplete="given-name" maxlength="50" required></label>';
  function name(){
    const s=document.getElementById('partner-name')?.value.trim();
    if(!s)notice('Enter the name you’d like to share.');
    return s;
  }
  async function home(){
    const current=account(),stamp=++seq;
    if(!current.userId||current.suspended){
      render('partners',bar('Prayer partner','you')+'<h1>Walk together.</h1><p>Sign in to accept this invitation.</p>'+action('partnerSignIn','Sign in'));
      return;
    }
    if(code){
      render('partners',bar('Invitation','you')+'<h1>Be a prayer partner.</h1><p>Only accept a link from someone you know. Your chosen name will be shared. You can leave at any time.</p><section class="fields">'+field()+action('partnerAccept','Accept invitation','','primary')+action('partnerDecline','Decline')+'</section>');
      return;
    }
    render('partners',bar('Prayer partner','you')+'<h1>Pray together.</h1><div id="partners" aria-live="polite">Checking invitations…</div>');
    const target=document.getElementById('partners');
    try{
      const {links,blocks=[]}=await api('/api/partners');
      if(!target.isConnected||account()!==current||stamp!==seq)return;
      const mine=links.find(row=>row.owner);
      target.className='fields';
      target.innerHTML=(mine?
        (mine.pending?'<p>'+ (Date.parse(mine.expiresAt)>Date.now()?'Your invitation is waiting for a response.':'This invitation has expired.')+'</p>':
        '<h2>'+esc(mine.name)+'</h2><p>'+(mine.ghost?(mine.seenAt?'Ghost Mode is on. Your partner acknowledged your notice.':'Ghost Mode is on. No acknowledgement yet.'):mine.feeling?'Last feeling shared · '+esc(mine.feeling):'Choose a feeling to share from a Promise.')+'</p>'+
        (mine.ghost||current.adFree?action('partnerGhost',mine.ghost?'Turn off Ghost Mode':'Turn on Ghost Mode',(mine.ghost?'visible:':'ghost:')+mine.linkId):'')+
        (mine.feeling&&!mine.ghost?action('partnerClear','Clear shared feeling',mine.linkId):'')+
        action('partnerBlock','Block partner',mine.linkId,'link danger'))
        +action('partnerStop',mine.pending?'Cancel invitation':'End partnership',mine.linkId,'link danger'):
        (current.adFree?'<p>Invite someone you trust. Only a feeling you choose to share or a Ghost Mode notice appears in their app.</p>'+field()+action('partnerInvite','Create private link','','primary'):
        '<p>Accepting an invitation is free. Pro members can invite a prayer partner and use Ghost Mode.</p>'+action('subscription','Explore Pro')))+
        links.filter(r=>!r.owner).map(r=>'<h2>Praying with '+esc(r.name)+'</h2><p>'+esc(r.ghost?'Taking time away':r.feeling||'Nothing shared yet')+
          (r.sharedAt?' · '+esc(new Date(r.sharedAt).toLocaleDateString()):'')+'</p>'+
          (r.ghost&&r.noticeId?(r.seenAt?'<p>Notice acknowledged</p>':action('partnerAck','Acknowledge notice',r.noticeId)):'')+
          action('partnerBlock','Block partner',r.linkId,'link danger')+
          action('partnerStop','Leave partnership',r.linkId,'link danger')).join('')+
        (blocks.length?'<h2>Blocked partners</h2>'+blocks.map(b=>action('partnerUnblock','Unblock '+esc(b.label),b.id)).join(''):'')+
        action('partners','Refresh');
    }catch{if(target.isConnected)target.innerHTML='<p>Couldn’t load invitations.</p>'+action('partners','Try again');}
  }
  async function update(action,id,question) {
    if(!id||question&&!window.confirm(question))return;
    const node=document.getElementById('partners');
    await submit({action,id});
    if(node?.isConnected)await home();
  }
  const actions={partners:home,partnerSignIn:signIn,
    async partnerInvite(){
      const label=name();if(!label)return;
      const node=document.getElementById('partners');
      const data=await submit({action:'invite',name:label});
      if(!node?.isConnected||!/^[a-f0-9]{64}$/.test(data.token))return;
      const url=new URL('/Promises.html',location.origin);url.hash='partner='+data.token;
      node.innerHTML='<p>Share this one-time link privately. It expires in 24 hours.</p><input readonly aria-label="Invitation link" id="partner-link">'+action('partnerCopy','Copy link','','primary')+action('partnerStop','Cancel invitation',data.linkId);
      node.querySelector('input').value=url.href;
    },
    async partnerCopy(){
      const input=document.getElementById('partner-link');
      try {await navigator.clipboard.writeText(input.value);notice('Link copied');}catch{input.select();notice('Select and copy this private link.');}
    },
    async partnerAccept(){const label=name();if(!label)return;try{await submit({action:'accept',token:code,name:label});code=null;await home();}catch{notice('This invitation may have expired or already been accepted.');}},
    partnerDecline(){code=null;home();},
    partnerStop:id=>update('stop',id,'Stop sharing and clear the shared status?'),
    partnerClear:id=>update('clear',id),
    partnerBlock:id=>update('block',id,'End partnerships in both directions and block future invitations from this account?'),
    partnerUnblock:id=>update('unblock',id,'Allow new invitations? Sharing stays off until a new invitation is accepted.'),
    partnerAck:id=>update('ack',id,'Tell your partner that you’ve read their notice?'),
    partnerGhost(value){
      const [action,id]=value.split(':');
      return update(action,id,action==='ghost'?'Let your prayer partner know in Promises that you’re taking time away? Your last shared feeling will be removed.':'');
    }
  };
  return {actions,home,get invited(){return Boolean(code)},reset(){seq++;code=null;},
    async share(media){
      const {links}=await api('/api/partners');
      const row=links.find(r=>r.owner&&!r.pending);
      if(!row||row.ghost)return home();
      if(!window.confirm('Share only “'+media.label+'” with '+row.name+'?'))return;
      await submit({action:'share',moodId:media.id,id:row.linkId});notice('Shared with your prayer partner');
    }};
}
