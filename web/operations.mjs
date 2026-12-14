// Attach to the current screen without replacing a draft or stopping a Live session.
let active,revision=0,opener;
const style=`
.promises-dialog {width:min(calc(100vw - 28px),470px);max-height:90svh;overflow:auto;color:#142043;border:none;border-radius:22px;padding:clamp(18px,5vw,28px);background:white;box-shadow:0 20px 100px #09183933}
.promises-dialog [role=alert]:focus{outline:none}
.promises-dialog summary{cursor:pointer;min-height:44px;padding:10px 0;font-weight:500}
.promises-dialog :focus-visible{outline:3px solid #3543c4;outline-offset:3px}
.promises-dialog::backdrop{background:#08173999}
.promises-dialog h2{font:400 1.85rem/1.14 Newsreader,Georgia,serif;margin:6px 0 14px}
.promises-dialog h3{font-size:1.02rem;margin:14px 0 6px;font-weight:500}
.promises-dialog p{margin:10px 0 16px;color:#415276;white-space:pre-line;overflow-wrap:anywhere}
.promises-dialog label,.promises-dialog button{font-size:1rem;margin:12px 0 0;line-height:1.44}
.promises-dialog label{display:block}
.promises-dialog label:has(input){display:flex;gap:12px;align-items:flex-start;min-height:44px}
.promises-dialog input[type=checkbox]{flex:0 0 21px;width:21px;height:21px;margin:1px 0;accent-color:#344add}
.promises-dialog a{text-decoration:underline;text-underline-offset:3px;color:#3045c3}
.promises-dialog textarea,.promises-dialog select{width:100%;background:#f2f5fd;border-radius:13px;padding:14px;border:1px solid #9facce;min-height:48px;margin-top:6px}
.promises-dialog button{border-radius:16px;width:100%;padding:12px;background:#edf2ff;color:#24359d;min-height:46px}
.promises-dialog button[data-primary]{background:#3543c4;color:white}
.promises-dialog article{padding:8px 0 18px;border-bottom:1px solid #dee5f2}
.promises-dialog [role=alert]{color:#a11a40}.promises-dialog [role=alert]:empty{display:none}
`;
function node(tag,value=''){
  const n=document.createElement(tag);n.textContent=value;return n;
}
function button(label,fn,primary=false){
  const el=node('button',label);
  el.type='button'; el.onclick=fn;
  if(primary)el.dataset.primary='';
  return el;
}
function notice(id,label){
  const link=node('a',label);link.href='/web/operations-notices.html#'+id;
  link.target='_blank';link.rel='noopener noreferrer';return link;
}
function check(parent,...segments){
  const label=node('label'),box=node('input'),copy=node('span');
  box.type='checkbox';copy.append(...segments);label.append(box,copy);parent.append(label);return box;
}
function dropdown(parent,title,options){
  const label=node('label',title),menu=node('select');
  for(const [value,text] of options){
    const opt=node('option',text);opt.value=value;menu.append(opt);
  }
  label.append(menu);parent.append(label);return menu;
}
export function clearSupport(){
  revision++;
  if(active){const el=active;active=null;if(el.open)el.close?.();el.remove();if(opener?.isConnected)opener.focus({preventScroll:true});opener=null}
}
export async function openSupport({api,section='care',ref,prayer,model,required=false,onDecline,onDelete}={}){
  clearSupport();
  const ticket=revision,live=()=>ticket===revision;
  const dialog=node('dialog'),title=node('h2'),view=node('div'),error=node('p');
  const complete=()=>{if(live())clearSupport()};
  const canLeave=()=>!sending&&(!view.querySelector('textarea')?.value.trim()||window.confirm('Discard this unsent message?'));
  const leave=()=>{if(live()&&canLeave()){complete();if(required)Promise.resolve(onDecline?.()).catch(()=>{})}};
  const close=button(required?'Sign out':'Close',leave);
  title.id='support-title';title.tabIndex=-1;
  error.setAttribute('role','alert');
  dialog.className='promises-dialog';dialog.setAttribute('aria-labelledby',title.id);
  dialog.append(node('style',style),title,view,error,close);
  if(required&&onDelete)dialog.append(button('Delete account',()=>{if(!sending&&live())onDelete()}));
  dialog.addEventListener('cancel',e=>{e.preventDefault();leave()});
  function screen(heading,...items){
    if(!live())return;
    title.textContent=heading;error.textContent='';view.replaceChildren(...items);
    if(!dialog.isConnected){opener=document.activeElement;document.body.append(dialog);active=dialog;if(dialog.showModal)dialog.showModal();else dialog.setAttribute("open","")}
    title.focus({preventScroll:true});dialog.scrollTop=0;
  }
  let sending=false;
  async function save(payload,after){
    if(sending||!live())return;
    sending=true;error.textContent='';view.inert=true;close.disabled=true;dialog.setAttribute('aria-busy','true');
    try {
      const response=await api('/api/operations','POST',payload);
      if(live())after(response);
    }catch{
      if(live())error.textContent='Could not confirm your changes. Check your connection and try again.';
    }finally{view.inert=false;sending=false;close.disabled=false;dialog.removeAttribute('aria-busy');}
  }
  function consentPage(data){
    const existing=data.consent?.version===data.version;
    if(required&&existing)return;
    screen(required?'Welcome to Promises':'Terms and data',
      node('p','Read how Promises uses your information and how to control it.'));
    const detail=node('p');
    detail.append(notice('ai','AI notice'),' · ',notice('providers','Third-party services'));
    view.append(detail);
    const terms=check(view,'I agree to the ',notice('terms','Terms and Conditions'),'.');
    const privacy=check(view,'I have read the ',notice('privacy','Privacy and Data Use notice'),'.');
    if(existing){terms.checked=true;privacy.checked=true;}
    view.append(node('h3','Optional contribution'));
    const training=check(view,'Allow my separately submitted examples to be considered for model training.');
    training.checked=existing&&data.consent.training===true;
    view.append(node('p','Saving a journal entry or speaking to the app never submits a training example.'));
    view.append(button(required?'Continue':'Save choices',()=>{
      if(!terms.checked||!privacy.checked){
        error.textContent='Please review the terms and privacy notice before continuing.';
        return;
      }
      save({action:'consent',accepted:true,privacy:true,training:training.checked,version:data.version},
        ()=>required?complete():screen('Choices saved',node('p','You can change your training preference at any time.')));
    },true));
  }
  function reportPage(){
    screen('Report this prayer');
    if(!api||!prayer||!ref){
      view.append(node('p',api?'Open a prayer to share it with reviewers.':'Sign in to send a report.'));
      return;
    }
    const source=({'On-device AI draft':'generated','Guided prayer':'local','Your own words':'edited'})[model]||
      (['local','generated','edited'].includes(model)?model:'authored');
    const id=crypto.randomUUID();
    view.append(node('h3',ref),node('p',prayer));
    const reason=dropdown(view,'Why are you reporting this?',[['alignment','Does not fit the passage'],['harmful','Harmful or pressuring'],['other','Another concern']]);
    const agree=check(view,'Send this prayer, reference, source and reason to a content reviewer.');
    reason.onchange=()=>{agree.checked=false};
    view.append(button('Send report',()=>{
      if(!agree.checked){error.textContent='Confirm what you want to send.';return}
      save({action:'report',consent:true,requestId:id,ref,prayer,reason:reason.value,
        model:source},
        row=>screen('Report received',node('p','Reference '+row.id+'. You can check the outcome under Prayer and follow-up.')));
    },true));
  }
  function handover(data,prior=null){
    screen(prior?'Choose another minister':'Ask for a conversation',node('p',prior?
      'Sending this request withdraws your earlier message. Only your new message goes to the minister you choose.':
      'Your chosen minister can respond here. Keep personal contact details out of your message.'));
    const available=data.ministers.filter(m=>m.key!==prior?.recipientKey);
    const choice=dropdown(view,'Who should receive this?',available.map(m=>[m.key,m.name+' · '+m.ministry]));
    const label=node('label','Message'),field=node('textarea');
    field.rows=4;field.maxLength=800;field.autocomplete='off';
    field.placeholder='I’d like someone to pray with me.';
    label.append(field);view.append(label);
    const agree=check(view,'Share this message with the selected minister for an in-app reply. I can withdraw it under Prayer and follow-up.');
    const id=crypto.randomUUID();
    choice.onchange=field.oninput=()=>{agree.checked=false};
    view.append(button('Send request',()=>{
      if(!field.value.trim()||!agree.checked){
        error.textContent='Write a message and confirm who can read it.';return;
      }
      save({...(prior?{action:'reroute',id:prior.id}:{action:'care'}),requestId:id,minister:choice.value,message:field.value.trim(),consent:true},
        row=>screen('Request received',node('p','Reference '+row.id+'. Check Prayer and follow-up for a reply.')));
    },true),button('Back',()=>{if(canLeave())carePage(data)}));
  }
  function carePage(data){
    screen('I want to follow Jesus',node('p','Jesus, I come to you as I am. Please forgive me, help me trust you, and teach me to follow you in the choices I make today. Amen.'),
      node('h3','A place to begin'),node('p','Read John 1:35–42. What would you like to ask Jesus?'));
    if(data?.ministers.length)view.append(button('Talk with a minister',()=>handover(data),true));
    else view.append(node('p',!api?'Sign in to check for available ministers.':
      !data?'We couldn’t check availability. Try again later.':'No minister is available here right now.'));
    if(data?.resources?.length){
      view.append(node('h3','More to explore'));
      for(const {title,content} of data.resources){
        const reading=node('details');
        reading.append(node('summary',title),node('p',content));view.append(reading);
      }
    }
    if(!data?.requests.length)return;
    view.append(node('h3','Your requests'));
    for(const req of data.requests){
      const row=node('article');
      row.append(node('strong',req.kind==='care'?(req.minister||'Care request'):'Prayer report'),
        node('p',req.status+' · '+new Date(req.createdAt).toLocaleDateString('en-GB')+'\n'+req.id));
      if(req.reply)row.append(node('p',req.reply));
      if(req.needsHandover)row.append(node('p','Please choose another minister or withdraw this request.'));
      if(req.kind==='care'&&['open','accepted'].includes(req.status)&&data.ministers.some(m=>m.key!==req.recipientKey))
        row.append(button('Choose another minister',()=>handover(data,req)));
      row.append(button('Withdraw',()=>{
        if(confirm('Withdraw this request and remove its message and reply?'))
          save({action:'withdraw',id:req.id},()=>{
            data.requests=data.requests.filter(x=>x.id!==req.id);carePage(data);
          });
      }));
      view.append(row);
    }
  }
  if(section==='report'){reportPage();return}
  if(!required)screen('One moment…');
  let data;
  try{if(api)data=await api('/api/operations')}catch{/* A failed lookup is never consent. */}
  if(!live())return;
  if(section==='care')carePage(data);
  else if(data)consentPage(data);
  else if(!required)screen('Terms and data',node('p','Your saved choices are unavailable. Try again later.'),notice('terms','Read the notices'));
}
