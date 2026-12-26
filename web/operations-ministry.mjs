// Only the verified minister's assigned cases are sent to this workspace.
let stop;
/** @param {{api:(path:string,method?:'GET'|'POST',body?:Record<string,unknown>)=>Promise<any>,account?:{userId?:string,suspended?:boolean},root?:HTMLElement|null,autoLoad?:boolean,assignedOnly?:boolean,artwork?:boolean}} options */
export function mountMinistry({api, account, root:target=null, autoLoad=false, assignedOnly=false, artwork=false}) {
  stop?.();
  const root=target||document.getElementById('ministry');
  if(!root)return;
  let current=true,busy=false,generation=0;
  const details=root.closest('details');
  const el=(tag,txt='')=>{const node=document.createElement(tag);node.textContent=txt;return node};
  const button=(label,fn)=>{
    const b=el('button',label);b.type='button';b.className='secondary';b.onclick=()=>{if(current&&!document.hidden&&root.contains(b))fn()};return b;
  };
  const message=el('p');message.setAttribute('role','status');
  function art(id){const img=el('img');img.src='/artwork/'+id+'.webp';img.setAttribute('alt','');img.setAttribute('aria-hidden','true');img.setAttribute('width','512');img.setAttribute('height','512');img.setAttribute('loading','lazy');img.setAttribute('decoding','async');img.className='ministry-art';return img;}
  function emptyInbox(){const row=el('div');row.className='ministry-empty-art';row.append(art('ops-care-inbox'));return row;}
  function reset(){
    generation++;
    root.replaceChildren();
    if(!account?.userId||account.suspended){root.append(el('p','Sign in to access your assigned requests.'));return}
    message.textContent='For assigned ministers with two-step verification.';
    root.append(message,button('Check for requests',()=>refresh()));
    if(!assignedOnly)root.append(button('Apply or check application',()=>refresh({action:'application'})));
  }
  const dirty=()=>[...root.querySelectorAll('[data-draft]')].some(node=>node.value.trim());
  function beforeExit(event){
    if(!dirty())return;
    event.preventDefault();event.returnValue=true;
  }
  function hide(){if(document.hidden)reset();else if(autoLoad)void refresh()}
  function toggle(){
    if(details.open)return;
    if(dirty()&&!document.hidden&&!window.confirm('Discard unsent replies and resource drafts?')){details.open=true;return}
    reset();
  }
  details?.addEventListener('toggle',toggle);
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('pagehide',reset);
  window.addEventListener('beforeunload',beforeExit);
  const dispose=()=>{
    current=false;
    generation++;
    root.replaceChildren();
    details?.removeEventListener('toggle',toggle);
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('pagehide',reset);
    window.removeEventListener('beforeunload',beforeExit);
    if(stop===dispose)stop=undefined;
  };
  stop=dispose;
  function application(record){
    root.replaceChildren(message);
    message.textContent='Ministry application';
    if(record){
      root.append(el('h3',record.name+' · '+record.ministry),
        el('p',record.correction?'A reviewer asked you to check your '+record.correction+'. Withdraw this submission before applying again.':
          'Awaiting independent checks. After approval, use Check for requests to accept your invitation.'),
        button(record.correction?'Withdraw and correct':'Withdraw application',()=>{
          if(confirm('Remove this application?'))refresh({action:'cancelApplication',id:record.id});
        }),button('Back',reset));
      return;
    }
    const form=el('form');
    form.autocomplete='off';
    function input(title,type,max){
      const label=el('label',title),field=el('input');
      field.type=type;field.required=true;
      if(type==='checkbox')label.prepend(field);else{
        field.maxLength=max;field.dataset.draft=title;field.style.width='100%';label.append(field);
      }
      form.append(label);return field;
    }
    const name=input('Display name','text',80),ministry=input('Ministry or church','text',100);
    const proof=el('select'),proofLabel=el('label','How can a reviewer verify your affiliation?');
    for(const [value,label] of [['letter','Signed ministry letter'],['directory','Church directory']]){
      const opt=el('option',label);opt.value=value;proof.append(opt);
    }
    proofLabel.append(proof);form.append(proofLabel);
    const action=el('button','Apply for review');
    action.type='submit';action.className='secondary';
    const training=input('I have completed safeguarding training and can provide a reference for independent checks.','checkbox');
    const conduct=input('I am 18 or older. I agree to protect confidentiality, use in-app replies only and return conflicts.','checkbox');
    form.append(action,button('Cancel',()=>{if(!dirty()||confirm('Discard the application?'))reset()}));
    form.onsubmit=e=>{
      e.preventDefault();
      if(document.hidden||!current||!root.contains(form))return;
      if(!training.checked||!conduct.checked||!name.value.trim()||!ministry.value.trim())return;
      if(confirm('Share your name, ministry and declarations with Promises administrators for review?'))
        refresh({action:'apply',name:name.value.trim(),ministry:ministry.value.trim(),proof:proof.value,training:true,conduct:true});
    };
    root.append(el('p','Your account, name, ministry and declarations go to a reviewer. Keep names of referees, documents and contact details out of this form. Supply evidence separately to the authorised reviewer. Your display name and ministry become visible only after approval and acceptance.'),form);
  }
  function requestCard({id,status,message:text,createdAt,turns,language,window:period,due}){
    const card=el('article');
    card.append(el('h3','Request '+id.slice(0,8)),el('p',new Date(createdAt).toLocaleString('en-GB')+' · '+status));
    if(due&&status!=='responded')card.append(el('p','Response due '+new Date(due).toLocaleString('en-GB')));
    if(status==='open')card.append(button('Accept request',()=>refresh({action:'accept',id})));
    if(status==='accepted'){
      if(language||period)card.append(el('p','Requested · '+[language,period&&period+' UTC'].filter(Boolean).join(' · ')));
      if(turns?.length){
        const history=el('details');
        history.append(el('summary','Earlier messages'));
        for(const turn of turns)history.append(el('p',turn.message),el('h3','Your reply'),el('p',turn.reply));
        card.append(history);
      }
      const label=el('label','In-app reply'),field=el('textarea');
      field.dataset.draft=id;field.maxLength=1000;field.rows=4;field.style.width='100%';field.autocomplete='off';
      label.append(field);
      card.append(el('p',text),label,button('Send reply',()=>{
        const reply=field.value.trim();
        if(!reply){field.focus();return}
        if(confirm('Send this reply to the person who asked for support?'))refresh({action:'reply',id,reply});
      }));
    }
    if(['accepted','open'].includes(status))card.append(button('Alert safeguarding',()=>{
      if(confirm('Flag this request for follow-up? Only its reference, status and timing will be shared.'))
        refresh({action:'escalate',id});
    }));
    if(['accepted','open'].includes(status))card.append(button('Return request',()=>{
      if(confirm('Unable to help or have a conflict? This removes the messages from your inbox and asks the member to choose again.'))
        refresh({action:'returnCase',id});
    }));
    if(status==='responded')card.append(button('Close request',()=>{if(confirm('Close this completed request?'))refresh({action:'close',id})}));
    return card;
  }
  function invitation({id,name,ministry,expires,days=30}){
    const until=new Date(expires).toLocaleString('en-GB');
    message.textContent='Ministry invitation · '+name+' · '+ministry;
    const agreement=el('label'),checked=el('input');
    checked.type='checkbox';checked.onchange=()=>{accept.disabled=!checked.checked};
    const accept=button('Accept invitation',()=>{if(checked.checked)refresh({action:'acceptInvite',id,induction:true})});
    accept.disabled=true;
    agreement.append(checked,' I have completed safeguarding induction and agree to the ministry code of conduct.');
    root.replaceChildren(message,...(artwork?[art('ministry-application')]:[]),el('p','Your name and ministry will appear in Prayer and follow-up. Access lasts '+days+(days===1?' day.':' days.')+' Respond by '+until+'.'),
      el('p','Respond in Promises, protect confidentiality and return any request where you have a conflict. Use Alert safeguarding for follow-up. Never request a private contact method.'),
      agreement,accept,
      button('Decline invitation',()=>refresh({action:'declineInvite',id})));
  }
  function library(resources){
    const panel=el('details'),form=el('form');
    panel.append(el('summary','Share a resource'),el('p','Offer a short teaching or reflection for review. Use your own words without links or contact details.'));
    const titleLabel=el('label','Title'),title=el('input'),bodyLabel=el('label','Reflection'),content=el('textarea');
    title.dataset.draft='resource-title';content.dataset.draft='resource-content';
    title.required=content.required=true;title.maxLength=100;content.maxLength=3000;content.rows=6;
    title.autocomplete=content.autocomplete='off';title.style.width=content.style.width='100%';
    const submit=el('button','Submit for review');submit.type='submit';submit.className='secondary';
    titleLabel.append(title);bodyLabel.append(content);form.append(titleLabel,bodyLabel,submit);
    form.onsubmit=e=>{
      e.preventDefault();
      if(document.hidden||!current||!root.contains(form))return;
      if(!title.value.trim()||!content.value.trim()||/(?:https?:|www\.|[<>]|@|\d(?:[\s()-]*\d){7})/i.test(title.value+' '+content.value)){
        message.textContent='Use plain text without links or contact details.';return;
      }
      if(confirm('Submit this resource for review and possible publication to members?'))
        refresh({action:'submitResource',title:title.value.trim(),content:content.value.trim()});
    };
    form.append(button('Cancel',()=>{
      if((title.value.trim()||content.value.trim())&&!window.confirm('Discard this resource draft?'))return;
      form.reset();panel.open=false;panel.querySelector('summary').focus();
    }));
    panel.append(form);
    if(resources.length)panel.append(el('h3','Your submissions'));
    for(const item of resources){
      panel.append(el('p',item.title+' · '+item.status));
      if(item.status==='rejected'&&item.revision)panel.append(button('Revise '+item.title,()=>{
        if((title.value.trim()||content.value.trim())&&!window.confirm('Replace the unsent resource draft?'))return;
        title.value=item.title;content.value=item.revision;title.focus();
      }));
    }
    return panel;
  }
  async function refresh(command){
    if(busy||!current||document.hidden)return;
    busy=true;
    const cycle=generation;
    let committed=false;
    root.setAttribute('aria-busy','true');
    const drafts=new Map([...root.querySelectorAll('[data-draft]')].map(field=>[field.dataset.draft,field.value]));
    const controls=[...root.querySelectorAll('button,input,textarea,select')].map(field=>[field,field.disabled]);
    for(const [field] of controls)field.disabled=true;
    message.textContent='Checking requests…';
    try{
      if(['application','apply','cancelApplication'].includes(command?.action)){
        if(command.action!=='application'){
          await api('/api/ministry','POST',command);committed=true;
        }
        if(!current||cycle!==generation||document.hidden)return;
        const state=await api('/api/ministry','POST',{action:'application'});
        if(!current||cycle!==generation||document.hidden)return;
        return application(state.application);
      }
      if(command){
        await api('/api/ministry','POST',command);
        committed=true;
        if(command.action==='reply')drafts.delete(command.id);
        if(command.action==='submitResource'){drafts.delete('resource-title');drafts.delete('resource-content');}
      }
      if(!current||cycle!==generation)return;
      if(command?.action==='declineInvite'){reset();message.textContent='Invitation declined.';return}
      const data=await api('/api/ministry');
      if(!current||cycle!==generation||document.hidden||(details&&!details.open))return;
      if(data.invitation)return invitation(data.invitation);
      const {cases,resources=[]}=data;
      message.textContent=command?.action==='escalate'?'Safeguarding alerted.':
        command?.action==='returnCase'?'Request returned.':command?.action==='reply'?'Reply sent.':command?.action==='close'?'Request closed.':
        command?.action==='submitResource'?'Resource sent for review.':cases.length?'Your assignments':'No requests awaiting your response.';
      root.replaceChildren(message,...(artwork&&cases.length===0?[emptyInbox()]:[]),...cases.map(requestCard),button('Refresh',()=>refresh()),library(resources));
      for(const field of root.querySelectorAll('[data-draft]')){
        const value=drafts.get(field.dataset.draft);
        if(value){field.value=value;if(field.closest('form'))field.closest('details').open=true;}
      }
    }catch(error){
      if(!current||cycle!==generation)return;
      if(committed){reset();message.textContent='Saved. Check for requests to reload your inbox.';return}
      if(error?.code==='consent_required'){reset();message.textContent='Review Terms and data in your personal app before applying.';return}
      if(command&&[400,429].includes(error?.status)){message.textContent='Check your submission or try again later.';return}
      reset();
      message.textContent='Access or request changed. Verify your assignment and sign in again with two-step verification.';
    }finally{busy=false;if(current){for(const [field,disabled] of controls)field.disabled=disabled;root.removeAttribute('aria-busy');}}
  }
  reset();
  if(autoLoad&&account?.userId&&!account.suspended)void refresh();
  return {dispose,hasDraft:dirty};
}
