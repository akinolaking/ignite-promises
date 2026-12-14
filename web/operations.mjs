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
  const canLeave=()=>!sending&&(!(view.dataset.unsent||view.querySelector('textarea')?.value.trim())||window.confirm('Discard this unsent message?'));
  const leave=()=>{if(live()&&canLeave()){complete();if(required)Promise.resolve(onDecline?.()).catch(()=>{})}};
  const close=button(required?'Sign out':'Close',leave);
  title.id='support-title';title.tabIndex=-1;
  error.setAttribute('role','alert');
  dialog.className='promises-dialog';dialog.setAttribute('aria-labelledby',title.id);
  dialog.append(node('style',style),title,view,error,close);
  if(required&&api){
    const quiet=button('Stop partner sharing',async()=>{
      if(sending||!live()||!window.confirm('End prayer partner links and call requests silently? Nothing is shared again until you allow new invitations.'))return;
      sending=true;quiet.disabled=true;view.inert=true;close.disabled=true;
      try{
        const result=await api('/api/partners','POST',{action:'quiet'});
        if(!result?.quiet)throw Error();
        if(live()){error.textContent='';quiet.textContent='Partner sharing stopped';}
      }catch{
        if(live()){quiet.disabled=false;error.textContent='Could not confirm that sharing stopped. Try again.';}
      }finally{sending=false;view.inert=false;close.disabled=false}
    });
    dialog.append(quiet);
  }
  if(required&&onDelete)dialog.append(button('Delete account',()=>{if(!sending&&live())onDelete()}));
  dialog.addEventListener('cancel',e=>{e.preventDefault();leave()});
  function screen(heading,...items){
    if(!live())return;
    title.textContent=heading;error.textContent='';view.replaceChildren(...items);
    if(!dialog.isConnected){opener=document.activeElement;document.body.append(dialog);active=dialog;if(dialog.showModal)dialog.showModal();else dialog.setAttribute("open","")}
    title.focus({preventScroll:true});dialog.scrollTop=0;
  }
  let sending=false,loadToken=0;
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
      node('p','Read how Promises uses your information and how to control it. Notices · '+data.version));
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
    const reason=dropdown(view,'Why are you reporting this?',[['alignment','Does not fit the passage'],['harmful','Harmful or pressuring'],['repeated','Repeated wording'],['other','Another concern']]);
    const agree=check(view,'Send this prayer, reference, source and reason to a content reviewer.');
    reason.onchange=()=>{agree.checked=false};
    view.append(button('Send report',()=>{
      if(!agree.checked){error.textContent='Confirm what you want to send.';return}
      save({action:'report',consent:true,requestId:id,ref,prayer,reason:reason.value,
        model:source},
        row=>screen('Report received',node('p','Reference '+row.id+'. You can check the outcome under Prayer and follow-up.')));
    },true));
  }
  function handover(data,prior=null,reply=false){
    const choices=data.ministers.filter(m=>reply?m.key===prior.recipientKey:m.key!==prior?.recipientKey);
    if(!choices.length){carePage(data);error.textContent='This person is no longer available. Refresh to check your choices.';return}
    const id=crypto.randomUUID();
    const heading=reply?'Reply to your minister':prior?'Choose another minister':'Ask for a conversation';
    screen(heading,node('p','Direct messages are for adults aged 18 or older.'));
    view.append(button('I’m 18 or older',compose,true),button('I’m younger or unsure',()=>{
      screen('Talk with someone you trust',node('p','You can keep praying and reading here. Ask a parent, carer or trusted adult to help you reach a safeguarding lead. You don’t need to send a message here.'),
        button('Back to prayer',()=>carePage(data)));
    }),button('Back',()=>carePage(data)));
    function compose(){
      screen(heading,node('p',prior&&!reply?
        'Sending withdraws your earlier message. Only your new message goes to the minister you choose.':
        'Replies appear in Prayer and follow-up. Keep personal contact details out of your message.'));
      const choice=dropdown(view,'Who should receive this?',choices.map(m=>[m.key,m.name+' · '+m.ministry]));
      const field=node('textarea'),label=node('label','Message');
      field.rows=4;field.maxLength=800;field.autocomplete='off';
      field.placeholder='I’d like someone to pray with me.';
      label.append(field);view.append(label);
      const preference=node('details');
      preference.append(node('summary','Reply preferences (optional)'));
      const menu=(name,options)=>dropdown(preference,name,[['','No preference'],...options.map(x=>[x,x])]);
      const language=menu('Language',['English','French','Yoruba','Igbo','Hausa','Portuguese','Spanish']);
      const period=menu('Time of day (UTC)',['Morning','Afternoon','Evening']);
      preference.append(node('p','The minister can see these preferences. Response times vary.'));
      if(!reply)view.append(preference);
      const back=button('Back',()=>{if(canLeave())carePage(data)});
      view.append(button('Review message',()=>{
        if(!field.value.trim()){error.textContent='Please write a message first.';field.focus();return}
        const recipient=choices.find(m=>m.key===choice.value);
        const fields=[...view.children];
        const preview=node('p',field.value.trim());
        screen('Review your message',node('h3',recipient.name+' · '+recipient.ministry),preview);
        const prefs=[language.value,period.value&&period.value+' UTC'].filter(Boolean).join(' · ');
        if(!reply&&prefs)view.append(node('p',prefs));
        if(prior&&!reply)view.append(node('p','Your old request will be withdrawn.'));
        const agree=check(view,'Share this message and selected preferences with '+recipient.name+' for an in-app reply.');
        const payload={action:reply?'followup':prior?'reroute':'care',adult:true,requestId:id,minister:recipient.key,message:field.value.trim(),consent:true,
          ...(prior?{id:prior.id}:{}),...(!reply&&language.value?{language:language.value}:{}),...(!reply&&period.value?{window:period.value}:{})};
        view.dataset.unsent='true';
        view.append(button(reply?'Send reply':'Send request',()=>{
          if(!agree.checked){error.textContent='Confirm who can read your message.';return}
          save(payload,row=>{
            delete view.dataset.unsent;
            screen('Request received',node('p','Reference '+row.id+'. Check Prayer and follow-up for a reply.'),
              button('View requests',reload));
          });
        },true),button('Edit message',()=>{
          delete view.dataset.unsent;screen(heading,...fields);field.focus();
        }));
      },true),back);
    }
  }
  async function reload(){
    if(!live()||!api)return;
    const cycle=++loadToken;
    screen('Checking requests…');
    try{const data=await api('/api/operations');if(live()&&cycle===loadToken)carePage(data)}
    catch{if(live()&&cycle===loadToken)screen('Couldn’t check requests',button('Try again',reload))}
  }
  function concern(data,req){
    screen('Raise a concern',node('p','This stops contact on this request. An independent safeguarding reviewer can see your reason, reference and timing. No message goes to the minister.'));
    const reason=dropdown(view,'What happened?',[['boundaries','Requested private contact'],['pressure','Pressure or coercion'],['conduct','Inappropriate behaviour'],['other','Another concern']]);
    if(req.reply)view.append(node('h3','Latest reply'),node('p',req.reply));
    const evidence=req.reply?check(view,'Include only the latest reply shown above.'):null;
    const agree=check(view,'Stop this conversation and send my concern for review.');
    reason.onchange=()=>{agree.checked=false};
    if(evidence)evidence.onchange=()=>{agree.checked=false};
    view.append(button('Stop contact and report',()=>{
      if(!agree.checked){error.textContent='Check the details before sending.';return}
      save({action:'concern',id:req.id,reason:reason.value,consent:true,evidence:evidence?.checked===true},
        ()=>screen('Contact stopped',node('p','Reference '+req.id+'. Your concern is in the safeguarding queue.'),button('View requests',reload)));
    },true),button('Back',()=>carePage(data)));
  }
  function carePage(data){
    screen('I want to follow Jesus',node('p','Jesus, I come to you as I am. Please forgive me, help me trust you, and teach me to follow you in the choices I make today. Amen.'),
      node('h3','A place to begin'),node('p','Read John 1:35–42. What would you like to ask Jesus?'));
    const next=node('details');
    next.append(node('summary','What happens next?'),node('p','You can pray without contacting anyone. Read John 1:35–42 today, then Luke 11:1–4 when you are ready. Consider sharing your questions with someone you trust.'));
    const passage=node('a','Read John 1 on Bible.com');passage.href='https://www.bible.com/bible/1/JHN.1.KJV';passage.target='_blank';passage.rel='noopener noreferrer';next.append(passage);
    view.append(next);
    if(data?.ministers?.length)view.append(button('Talk with a minister',()=>handover(data),true));
    else view.append(node('p',!api?'Sign in to check for available ministers.':
      !data?'We couldn’t check availability. Try again later.':'No minister is available here right now.'));
    if(api)view.append(button('Refresh requests',reload));
    if(data?.resources?.length){
      view.append(node('h3','More to explore'));
      for(const {title,content} of data.resources){
        const reading=node('details');
        reading.append(node('summary',title),node('p',content));view.append(reading);
      }
    }
    if(!data?.requests?.length)return;
    view.append(node('h3','Your requests'));
    for(const req of data.requests){
      const row=node('article');
      row.append(node('strong',req.kind==='care'?(req.minister||'Care request'):'Prayer report'),
        node('p',req.status+' · '+new Date(req.updatedAt||req.createdAt).toLocaleDateString('en-GB')+'\n'+req.id));
      if(req.turns?.length){
        const earlier=node('details');
        earlier.append(node('summary','Earlier messages'));
        for(const m of req.turns)earlier.append(node('h3','You'),node('p',m.message),node('h3','Minister'),node('p',m.reply));
        row.append(earlier);
      }
      if(req.message)row.append(node('h3','Your message'),node('p',req.message));
      if(req.reply)row.append(node('h3','Reply'),node('p',req.reply));
      if(req.kind==='report'){
        if(req.outcome)row.append(node('p',req.outcome==='referred'?'The reviewer identified a concern.':'Review completed.'));
        if(req.appealed&&!req.outcome)row.append(node('p','Awaiting a second reviewer.'));
        if(req.mayAppeal)row.append(button('Ask for independent review',()=>{
          if(confirm('Send the original report to a different reviewer?'))
            save({action:'appeal',id:req.id,consent:true},reload);
        }));
      }else if(req.stopped){
        row.append(node('p',req.reviewed?'Contact stopped. Your concern has been reviewed.':'Contact stopped. Awaiting independent review.'));
      }else{
        if(req.needsHandover)row.append(node('p','Please choose another minister or withdraw this request.'));
        if(req.status==='responded'&&req.recipientKey&&!req.needsHandover&&(req.turns?.length||0)<3)
          row.append(button('Reply to minister',()=>handover(data,req,true)));
        if(['open','accepted'].includes(req.status)&&data.ministers.some(m=>m.key!==req.recipientKey))
          row.append(button('Choose another minister',()=>handover(data,req)));
        row.append(button('Raise a concern',()=>concern(data,req)));
      }
      row.append(button('Withdraw',()=>{
        if(confirm('Withdraw this request and remove its messages, replies and any linked concern?'))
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
