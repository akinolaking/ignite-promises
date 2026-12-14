// Only the verified minister's assigned cases are sent to this workspace.
let stop;
export function mountMinistry({api, account}) {
  stop?.();
  const root=document.getElementById('ministry');
  if(!root)return;
  let current=true,busy=false,generation=0;
  const details=root.closest('details');
  const el=(tag,txt='')=>{const node=document.createElement(tag);node.textContent=txt;return node};
  const button=(label,fn)=>{
    const b=el('button',label);b.type='button';b.className='secondary';b.onclick=fn;return b;
  };
  const message=el('p');message.setAttribute('role','status');
  function reset(){
    generation++;
    root.replaceChildren();
    if(!account?.userId||account.suspended){root.append(el('p','Sign in to access your assigned requests.'));return}
    message.textContent='For assigned ministers with two-step verification.';
    root.append(message,button('Check for requests',()=>refresh()));
  }
  const dirty=()=>[...root.querySelectorAll('[data-draft]')].some(node=>node.value.trim());
  function beforeExit(event){
    if(!dirty())return;
    event.preventDefault();event.returnValue=true;
  }
  function hide(){if(document.hidden)reset()}
  function toggle(){
    if(details.open)return;
    if(dirty()&&!document.hidden&&!window.confirm('Discard unsent replies and resource drafts?')){details.open=true;return}
    reset();
  }
  details?.addEventListener('toggle',toggle);
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('pagehide',reset);
  window.addEventListener('beforeunload',beforeExit);
  stop=()=>{
    current=false;
    root.replaceChildren();
    details?.removeEventListener('toggle',toggle);
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('pagehide',reset);
    window.removeEventListener('beforeunload',beforeExit);
  };
  function requestCard({id,status,message:text,createdAt}){
    const card=el('article');
    card.append(el('h3','Request '+id.slice(0,8)),el('p',new Date(createdAt).toLocaleString('en-GB')+' · '+status));
    if(status==='open')card.append(button('Accept request',()=>refresh({action:'accept',id})));
    if(status==='accepted'){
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
    if(status==='responded')card.append(button('Close request',()=>{if(confirm('Close this completed request?'))refresh({action:'close',id})}));
    return card;
  }
  function invitation({id,name,ministry,expires}){
    const until=new Date(expires).toLocaleString('en-GB');
    message.textContent='Ministry invitation · '+name+' · '+ministry;
    root.replaceChildren(message,el('p','Your name and ministry will appear in Prayer and follow-up. Access lasts 30 days. Respond by '+until+'.'),
      button('Accept invitation',()=>refresh({action:'acceptInvite',id})),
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
    for(const item of resources)panel.append(el('p',item.title+' · '+item.status));
    return panel;
  }
  async function refresh(command){
    if(busy||!current)return;
    busy=true;
    const cycle=generation;
    let committed=false;
    root.setAttribute('aria-busy','true');
    const drafts=new Map([...root.querySelectorAll('[data-draft]')].map(field=>[field.dataset.draft,field.value]));
    message.textContent='Checking requests…';
    try{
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
        command?.action==='reply'?'Reply sent.':command?.action==='close'?'Request closed.':
        command?.action==='submitResource'?'Resource sent for review.':cases.length?'Your assignments':'No requests awaiting your response.';
      root.replaceChildren(message,...cases.map(requestCard),button('Refresh',()=>refresh()),library(resources));
      for(const field of root.querySelectorAll('[data-draft]')){
        const value=drafts.get(field.dataset.draft);
        if(value){field.value=value;if(field.closest('form'))field.closest('details').open=true;}
      }
    }catch(error){
      if(!current||cycle!==generation)return;
      if(committed){reset();message.textContent='Saved. Check for requests to reload your inbox.';return}
      if(command&&[400,429].includes(error?.status)){message.textContent='Check your submission or try again later.';return}
      reset();
      message.textContent='Access or request changed. Verify your assignment and sign in again with two-step verification.';
    }finally{busy=false;if(current)root.removeAttribute('aria-busy')}
  }
  reset();
}
