// Only the verified minister's assigned cases are sent to this workspace.
let stop;
export function mountMinistry({api, account}) {
  stop?.();
  const root=document.getElementById('ministry');
  if(!root)return;
  let current=true,busy=false;
  const details=root.closest('details');
  const el=(tag,txt='')=>{const node=document.createElement(tag);node.textContent=txt;return node};
  const button=(label,fn)=>{
    const b=el('button',label);b.type='button';b.className='secondary';b.onclick=fn;return b;
  };
  const message=el('p');message.setAttribute('role','status');
  function reset(){
    root.replaceChildren();
    if(!account?.userId||account.suspended){root.append(el('p','Sign in to access your assigned requests.'));return}
    message.textContent='For assigned ministers with two-step verification.';
    root.append(message,button('Check for requests',()=>refresh()));
  }
  function hide(){if(document.hidden)reset()}
  function toggle(){if(!details.open)reset()}
  details?.addEventListener('toggle',toggle);
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('pagehide',reset);
  stop=()=>{
    current=false;
    root.replaceChildren();
    details?.removeEventListener('toggle',toggle);
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('pagehide',reset);
  };
  function requestCard({id,status,message:text,createdAt}){
    const card=el('article');
    card.append(el('h3','Request '+id.slice(0,8)),el('p',new Date(createdAt).toLocaleString('en-GB')+' · '+status));
    if(status==='open')card.append(button('Accept request',()=>refresh({action:'accept',id})));
    if(status==='accepted'){
      const label=el('label','In-app reply'),field=el('textarea');
      field.maxLength=1000;field.rows=4;field.style.width='100%';field.autocomplete='off';
      label.append(field);
      card.append(el('p',text),label,button('Send reply',()=>{
        const reply=field.value.trim();
        if(!reply){field.focus();return}
        if(confirm('Send this reply to the person who asked for support?'))refresh({action:'reply',id,reply});
      }));
    }
    if(status==='responded')card.append(button('Close request',()=>refresh({action:'close',id})));
    return card;
  }
  async function refresh(command){
    if(busy||!current)return;
    busy=true;
    message.textContent='Checking requests…';
    try{
      if(command)await api('/api/ministry','POST',command);
      if(!current)return;
      const {cases}=await api('/api/ministry');
      if(!current||document.hidden||(details&&!details.open))return;
      message.textContent=cases.length?'Your assignments':'No requests awaiting your response.';
      root.replaceChildren(message,...cases.map(requestCard),button('Refresh',()=>refresh()));
    }catch{
      if(!current)return;
      reset();
      message.textContent='Access or request changed. Verify your assignment and sign in again with two-step verification.';
    }finally{busy=false}
  }
  reset();
}
