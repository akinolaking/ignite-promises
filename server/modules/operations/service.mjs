import { createHash, randomUUID } from 'node:crypto';
import { Problem, bad } from '../../shared/errors.mjs';

const version='2026-12-14.2';
const validId = x => typeof x==='string' && /^user_[a-zA-Z0-9]{2,100}$/.test(x);
const uuid = value => {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)) bad();
  return value;
};
const member = userId => ({userId,role:'member'});
const missing = () => { throw new Problem(409,'This item is no longer available. Refresh and try again.'); };
function text(s,max) {
  if (typeof s!=='string' || !s.trim() || s.length>max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)) bad('Check your message.');
  return s.trim();
}
function allowed(body, fields) {
  if (Object.keys(body).some(k=>k!=='action'&&!fields.includes(k))) bad();
}
function directory(env) {
  let list;
  try { list=JSON.parse(env.PROMISES_MINISTERS || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter(x=>validId(x?.id)&&[x.name,x.ministry].every(v=>typeof v==='string' && v.trim() && v.length<=100))
    .map(({id,name,ministry}) => ({
      id,name,ministry,key:createHash('sha256').update(JSON.stringify([id,name,ministry])).digest('hex').slice(0,32)
    }));
}
function requireMfa({factorAge,staffVerificationAge,staffVerificationMethod},maxAge=60) {
  const recent=age=>Number.isInteger(age)&&age>=0&&age<=maxAge;
  if(!recent(factorAge)&&!(staffVerificationMethod==='clerk_email_code'&&recent(staffVerificationAge)&&staffVerificationAge<maxAge))
    throw new Problem(403,'Sign in again with two-step verification.','mfa_required');
}
export function operationsService(store,env,gateways) {
  const has=(key,userId)=>validId(userId) && (env[key]||'').split(',').map(x=>x.trim()).includes(userId);
  const admin=id=>has('PROMISES_SUPER_ADMINS',id);
  const reviewer=id=>has('PROMISES_REVIEWERS',id);
  function denied() { throw new Problem(403,'You do not have access to this workspace.','staff_required'); }
  async function requireConsent(userId) {
    if ((await store.consent(member(userId)))?.version!==version)
      throw new Problem(403,'Please review the current terms and privacy notice.','consent_required');
  }
  // These names are navigation hints for the signed-in member only. Workspace
  // endpoints still verify the assignment, second factor and scope on every call.
  async function mobileWorkspaces(ctx) {
    const {userId}=ctx;
    const none={workspaces:[]};
    if(!validId(userId)||admin(userId)||reviewer(userId))return none;
    if(directory(env).some(entry=>entry.id===userId))return {workspaces:['ministry']};
    const grant=await store.assignment(ctx);
    if(grant){
      if(grant.scope==='minister')return grant.accepted?{workspaces:['ministry']}:{...none,ministryInvitation:true};
      if(grant.accepted&&['technical','safeguarding'].includes(grant.scope))return {workspaces:[grant.scope]};
      return none;
    }
    // A delegated report reviewer is not an independent case reviewer.
    if(policy?.members.has(userId)&&!await store.reviewer(ctx))return {workspaces:['reviewer']};
    return none;
  }
  async function account({userId},body) {
    const ctx=member(userId);

    if (!body) {
      const {consent,requests,resources}=await store.home(ctx);
      const [ministers,navigation]=await Promise.all([
        activeDirectory(ctx),
        // A failed role lookup must not expose workspaces or block notice review.
        mobileWorkspaces(ctx).catch(()=>({}))
      ]);
      return {
        version,consent,resources,...navigation, ministers:ministers.map(({key,name,ministry})=>({key,name,ministry})),
        requests:requests.map(({recipient,prompted,...row})=>{
          const minister=ministers.find(m=>m.id===recipient);
          return {...row,minister:minister?.name,recipientKey:minister?.key,
            needsHandover:row.kind==='care'&&['open','accepted'].includes(row.status)&&(prompted||!minister)};
        })
      };
    }
    if (body.action==='consent') {
      allowed(body,['version','accepted','privacy','training']);
      if(body.version!==version||body.accepted!==true||body.privacy!==true||typeof body.training!=='boolean')
        bad('Review the current terms and privacy notice.');
      return store.accept(ctx,version,body.training);
    }
    if(body.action==='withdraw') {
      allowed(body,['id']);
      return await store.withdraw(ctx,uuid(body.id)) ?? missing();
    }
    if(body.consent!==true) bad('Confirm what you would like to share.');
    if(body.action==='concern'){
      allowed(body,['consent','id','reason','evidence']);
      if(!['boundaries','pressure','conduct','other'].includes(body.reason)||typeof body.evidence!=='boolean')bad();
      // A safety report must remain available even if a policy update is pending.
      return await store.step(ctx,uuid(body.id),'concern',{reason:body.reason,evidence:body.evidence})??missing();
    }
    if(body.action==='appeal'){
      allowed(body,['consent','id']);
      return await store.step(ctx,uuid(body.id),'appeal')??missing();
    }
    const requestId=uuid(body.requestId);
    let recipient=null,payload;
    if(body.action==='care'||body.action==='reroute'||body.action==='followup'){
      allowed(body,['requestId','minister','message','consent','adult',
        ...(body.action==='followup'?[]:['language','window']),...(body.action==='care'?[]:['id'])]);
      if(body.adult!==true)bad('Direct contact is only available for adults.');
      if(body.language!==undefined&&!['English','French','Yoruba','Igbo','Hausa','Portuguese','Spanish'].includes(body.language))bad();
      if(body.window!==undefined&&!['Morning','Afternoon','Evening'].includes(body.window))bad();
      if(typeof body.minister!=='string'||!/^[a-f0-9]{32}$/.test(body.minister))bad();
      const ministers=await activeDirectory(ctx);
      const selected=ministers.find(m=>m.key===body.minister);
      if(!selected) bad('Select an available minister.');
      recipient=selected.id;
      const message=text(body.message,800);
      if(body.action==='followup'){
        await requireConsent(userId);
        return await store.step(ctx,uuid(body.id),'followup',{recipient,message,requestId,adult:true})??missing();
      }
      payload={message,recipientName:selected.name,ministry:selected.ministry,version,adult:true,
        language:body.language||null,window:body.window||null};
    } else if (body.action==='report') {
      allowed(body,['requestId','prayer','ref','model','reason','consent']);
      if(!['alignment','harmful','repeated','other'].includes(body.reason)||
         !['authored','local','generated','edited'].includes(body.model)) bad();
      const revision={local:'guided-v2',generated:'browser-prompt-v1',edited:'member-v1',authored:'authored-v1'}[body.model];
      payload={prayer:text(body.prayer,2000),ref:text(body.ref,120),model:body.model,revision,reason:body.reason,version};
    } else bad();
    await requireConsent(userId);
    if(body.action==='reroute'){
      payload.previous=uuid(body.id);
      return await store.reroute(ctx,body.id,{requestId,recipient,payload})??missing();
    }
    const row=await store.open(ctx,{requestId,kind:body.action,recipient,payload});
    if(!row) throw new Problem(429,'This request could not be submitted. Please try later.');
    return row;
  }
  async function activeDirectory(ctx){
    const known=directory(env);
    const active=await store.ministers(ctx);
    for(const m of active)if(!known.some(x=>x.id===m.id)){
      const key=createHash('sha256').update(JSON.stringify([m.id,m.name,m.ministry])).digest('hex').slice(0,32);
      known.push({...m,key});
    }
    return known.filter(x=>x.id!==ctx.userId);
  }
  async function recordRequest({requestId,route,method,status,elapsedMs}={}){
    if(!Number.isInteger(status)||status<100||status>599||!Number.isFinite(elapsedMs)||elapsedMs<0)return false;
    const accepted=['config','account','me','entries','operations','cockpit','ministry','reviews','partners','billing','stripeWebhook','paystackWebhook','live','media','today','todayEditorial','staffMfa','staffMembers','notifications','prayerShares','spiritualState','prayerBoard','prayerBoardStaff','faith','faithEditorial','feedback','feedbackStaff'];
    await store.record({
      requestId:typeof requestId==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)?requestId:randomUUID(),
      route:accepted.includes(route)?route:'unknown',method:['GET','POST','PUT','DELETE'].includes(method)?method:'OTHER',
      status,elapsedMs:Math.min(900000,Math.round(elapsedMs))
    });
    return true;
  }
  async function mediaPolicy(){
    try {
      const active=await store.policy();
      return {scripture:active.scripture===true,music:active.music===true,generated:active.generated===true};
    }catch{return {scripture:false,music:false,generated:false}}
  }
  async function join(userId,body){
    allowed(body,body.action==='acceptInvite'?['id','induction']:['id']);
    if(body.action==='acceptInvite'&&body.induction!==true)bad('Complete the role induction before accepting.');
    return await store.assignmentChange({userId,role:'invitee'},uuid(body.id),body.action)??missing();
  }
  async function cockpit(principal,body) {
    requireMfa(principal,['invite','revoke','offboard','control','stop','acceptInvite','reviewResource','returnApplication'].includes(body?.action)?5:60);
    const {userId}=principal;
    const isAdmin=admin(userId);
    if(body?.action==='staffQueue'){
      allowed(body,['scope']);
      // A mobile read must never fall back to the administrator dashboard,
      // global reports, invitation details or a different role's queue.
      if(isAdmin||reviewer(userId)||!['technical','safeguarding'].includes(body.scope))denied();
      const grant=await store.assignment(member(userId));
      if(!grant?.accepted||grant.scope!==body.scope)denied();
      const ctx={userId,role:grant.scope,assignment:grant.id};
      if(grant.scope==='technical')return {role:grant.scope,...await store.technical(ctx)};
      return {role:grant.scope,alerts:await store.safeguard(ctx)};
    }
    if(['acceptInvite','declineInvite'].includes(body?.action))return join(userId,body);
    let ctx={userId,role:'admin'};
    if(isAdmin){
      if(!body){
        const result={role:'admin',...await store.dashboard(ctx)};
        if(gateways&&store.subscriptionCounts){
          const summary=await store.subscriptionCounts(ctx).catch(()=>null);
          result.finance={providers:gateways,summary,subscriptions:summary?
            summary.filter(row=>row.status==='active').reduce((n,row)=>n+row.count,0):null};
        }
        return result;
      }
      if(body.action==='returnApplication'){
        allowed(body,['reason','id']);
        if(!['affiliation','training','reference'].includes(body.reason))bad();
        return await store.returnApplication(ctx,uuid(body.id),body.reason)??missing();
      }
      if(body.action==='invite'){
        allowed(body,['user','scope','name','ministry','verified','checked','days','application']);
        const days=body.days===undefined?30:body.days;
        if(![1,7,30].includes(days))bad();
        const {user,scope,verified,checked}=body;
        if(!validId(user)||user===userId||admin(user)||reviewer(user)||directory(env).some(x=>x.id===user)||
            !['minister','technical','safeguarding','reviewer'].includes(scope)||verified!==true||
            typeof checked!=='boolean'||(!checked&&['minister','safeguarding'].includes(scope)))bad();
        const name=text(body.name,80);
        const ministry=scope==='minister'?text(body.ministry,100):null;
        if(await store.reviewer(member(user)))missing();
        const application=body.application===undefined?null:uuid(body.application);
        if(application&&scope!=='minister')bad();
        return await store.invite(ctx,{user,scope,name,ministry,checked,days,application})??missing();
      }
      if(body.action==='offboard'){
        allowed(body,['id']);
        return await store.assignmentChange(ctx,uuid(body.id),body.action)??missing();
      }
      if(body.action==='stop'){
        allowed(body,['handle','reason']);
        if(typeof body.handle!=='string'||!/^[0-9a-f]{64}$/.test(body.handle)||
          !['safety','rights','abuse'].includes(body.reason))bad();
        return await store.stop(ctx,body.handle,body.reason)??missing();
      }
      if(body.action==='reviewLive'){
        allowed(body,['id']);
        return await store.resolveLive(ctx,uuid(body.id))??missing();
      }
      if(body.action==='control'){
        allowed(body,['provider','enabled']);
        if(!['scripture','music','generated','pro'].includes(body.provider)||typeof body.enabled!=='boolean')bad();
        return await store.control(ctx,body.provider,body.enabled)??missing();
      }
      if(body.action==='reviewResource'){
        allowed(body,body.status==='published'?['id','status','rights','accessible']:['id','status']);
        if(body.status==='published'&&(body.rights!==true||body.accessible!==true))bad('Check rights and accessible text before publication.');
        if(!['published','rejected','retired'].includes(body.status))bad();
        return await store.reviewResource(ctx,uuid(body.id),body.status)??missing();
      }
      // Existing grants can only be revoked. All new access requires acceptance.
      if(body.action==='revoke'){
        allowed(body,['reviewer']);
        if(!validId(body.reviewer)||body.reviewer===userId||admin(body.reviewer)||reviewer(body.reviewer))bad();
        return await store.access(ctx,body.reviewer,false)??missing();
      }
      if(body.action==='grant')bad('Issue a staff invitation.');
    }else{
      if(['invite','offboard','stop','reviewLive','control','reviewResource','grant','revoke'].includes(body?.action))denied();
      if(reviewer(userId))ctx={userId,role:'reviewer'};
      else {
        const grant=await store.assignment(member(userId));
        if(grant&&!grant.accepted){
          if(body)denied();
          return {role:'invited',invitation:grant};
        }
        if(grant?.accepted&&grant.scope!=='minister')ctx={userId,role:grant.scope,assignment:grant.id};
        else if(!grant&&await store.reviewer(member(userId)))ctx={userId,role:'reviewer',delegated:true};
        else denied();
      }
    }
    if(ctx.role==='reviewer'){
      if(!body)return {role:'reviewer',cases:await store.inbox(ctx)};
      if(!['flag','resolve'].includes(body.action))denied();
      const flag=body.action==='flag';
      allowed(body,flag?['id']:['id','outcome']);
      if(!flag&&!['reviewed','referred'].includes(body.outcome))bad('Record a review outcome.');
      return await store.change(ctx,{id:uuid(body.id),status:flag?'flagged':'resolved',
        from:flag?['open']:['open','flagged'],outcome:body.outcome})??missing();
    }
    if(body?.action==='resolveConcern'&&ctx.role==='safeguarding'){
      allowed(body,['id']);
      return await store.step(ctx,uuid(body.id),'resolveConcern')??missing();
    }
    if(!body&&ctx.role==='safeguarding')return {role:ctx.role,alerts:await store.safeguard(ctx)};
    if(!body&&ctx.role==='technical')return {role:ctx.role,...await store.technical(ctx)};
    if(['claimAlert','promptHandover'].includes(body?.action)&&(isAdmin||ctx.role==='safeguarding')){
      allowed(body,['id']);
      if(body.action==='promptHandover')return await store.prompt(ctx,uuid(body.id))??missing();
      return await store.escalate(ctx,uuid(body.id),true)??missing();
    }
    if(isAdmin||ctx.role==='technical'){
      if(body?.action==='incident'){
        allowed(body,['category','priority','trace']);
        if(body.trace!==undefined)uuid(body.trace);
        if(!['audio','billing','accounts','ai','sync','security'].includes(body.category)||!['urgent','standard'].includes(body.priority))bad();
        return await store.incident(ctx,body)??missing();
      }
      if(['claimIncident','resolveIncident'].includes(body?.action)){
        const resolving=body.action==='resolveIncident';
        allowed(body,resolving?['id','resolution']:['id']);
        if(resolving&&!['recovered','mitigated','duplicate','false-alarm'].includes(body.resolution))bad();
        return await store.incident(ctx,{action:body.action,id:uuid(body.id),resolution:body.resolution})??missing();
      }
    }
    denied();
  }
  async function ministry(principal,body) {
    const applying=['application','apply','cancelApplication'].includes(body?.action);
    if(!(env.PROMISES_MINISTRY_APPLICATION_V3==='true'&&applying&&Number.isInteger(principal.applicationVerificationAge)&&principal.applicationVerificationAge>=0&&principal.applicationVerificationAge<60))
      requireMfa(principal,body?.action==='acceptInvite'?5:60);
    const {userId}=principal;
    if(['application','apply','cancelApplication'].includes(body?.action)){
      const ctx=member(userId);
      if(body.action==='cancelApplication'){
        allowed(body,['id']);
        return await store.application(ctx,body.action,{id:uuid(body.id)})??missing();
      }
      if(admin(userId)||reviewer(userId)||directory(env).some(x=>x.id===userId)||await store.assignment(ctx)||await store.reviewer(ctx))denied();
      await requireConsent(userId);
      if(body.action==='application'){
        allowed(body,[]);
        return {application:await store.application(ctx,body.action)||null};
      }
      allowed(body,['name','ministry','proof','conduct','training']);
      if(env.PROMISES_MINISTRY_APPLICATION_V3==='true'&&!await store.applicationEligible(ctx))bad('Ministry service applications are available to adults with a completed profile.');
      const name=text(body.name,80),ministry=text(body.ministry,100);
      if(body.training!==true||body.conduct!==true||!['letter','directory'].includes(body.proof)
        ||/(?:https?:|www\.|[<>@]|\d(?:[\s()-]*\d){7})/i.test(name+' '+ministry))bad();
      return await store.application(ctx,body.action,{name,ministry,proof:body.proof})??missing();
    }
    const ctx={userId,role:'minister'};
    if(!directory(env).some(x=>x.id===userId)){
      const grant=await store.assignment(member(userId));
      if(!grant||grant.scope!=='minister')denied();
      if(!grant.accepted){
        if(!body)return {invitation:grant};
        if(['acceptInvite','declineInvite'].includes(body.action))return join(userId,body);
        denied();
      }
      ctx.assignment=grant.id;
    }
    if(!body)return store.inbox(ctx);
    if(body.action==='submitResource'){
      allowed(body,['title','content']);
      const title=text(body.title,100),content=text(body.content,3000);
      if(/(?:https?:|www\.|[<>]|@|\d(?:[\s()-]*\d){7})/i.test(title+' '+content))bad('Submit plain text without contact details or links.');
      return await store.submitResource(ctx,title,content)??missing();
    }
    const id=uuid(body.id);
    allowed(body,body.action==='reply'?['id','reply']:['id']);
    if(body.action==='returnCase')return await store.step(ctx,id,'returnCase')??missing();
    if(body.action==='escalate')return await store.escalate(ctx,id,false)??missing();
    const fields=body.action==='accept'?{status:'accepted',from:['open']}:
      body.action==='reply'?{status:'responded',from:['accepted'],reply:text(body.reply,1000)}:
      body.action==='close'?{status:'closed',from:['responded']}:bad();
    return await store.change(ctx,{id,...fields})??missing();
  }
  // Independent review is a separate opt-in directory of already verified
  // identities. A cockpit invitation, global report role or email cannot join it.
  function reviewPolicy(){
    if(env.PROMISES_INDEPENDENT_REVIEWS!=='true')return null;
    try{
      const {name,email}=JSON.parse(env.PROMISES_REVIEW_LIAISON);
      if(typeof email!=='string'||email.length>254||!/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email))return null;
      const roster=JSON.parse(env.PROMISES_INDEPENDENT_REVIEWERS);
      if(!Array.isArray(roster)||!roster.length||roster.length>50)return null;
      const members=new Map();
      for(const item of roster){
        const id=item?.id;
        if(!validId(id)||item.verified!==true||members.has(id)||admin(id)||reviewer(id)||
            directory(env).some(entry=>entry.id===id))return null;
        const key=createHash('sha256').update('independent-review:'+id).digest('hex').slice(0,32);
        members.set(id,{key,name:text(item.name,80)});
      }
      return {members,liaison:{name:text(name,80),email}};
    }catch{return null;}
  }
  const policy=reviewPolicy();
  async function reviews(principal,body,staff=false){
    requireMfa(principal,body?.action==='assign'?5:60);
    const {userId}=principal;
    if(!validId(userId)||reviewer(userId)||directory(env).some(entry=>entry.id===userId))denied();
    const independent=policy.members.has(userId);
    if(!body&&independent===staff)denied();
    let ctx={userId,role:'admin'};
    if(!admin(userId)){
      const assignment=await store.assignment(member(userId));
      if(independent){
        if(assignment||await store.reviewer(member(userId)))denied();
        ctx={userId,role:'independent'};
      }else if(assignment?.accepted&&assignment.scope==='safeguarding'){
        ctx={userId,role:'safeguarding',assignment:assignment.id};
      }else denied();
    }
    if(!body){
      const cases=(await store.reviewList(ctx)).map(({id,status,reason,assigned,started,finished})=>{
        const timeline=[{status:'assigned',at:assigned}];
        if(started)timeline.push({status:'in_review',at:started});
        if(finished)timeline.push({status,at:finished});
        return {id,status,level:['intervention','not_resolved'].includes(status)?3:2,reason,timeline,liaison:policy.liaison};
      });
      return {role:ctx.role,cases,reviewers:independent?[]:[...policy.members.values()]};
    }
    if(body.action==='assign'){
      if(independent)denied();
      allowed(body,['id','reviewer','reason']);
      const target=[...policy.members].find(([,item])=>item.key===body.reviewer)?.[0];
      if(!target||target===userId||!['boundaries','pressure','conduct','other'].includes(body.reason))bad();
      return await store.reviewStep(ctx,uuid(body.id),'assigned',target,body.reason,version)??missing();
    }
    if(!independent)denied();
    if(body.action==='start'){
      allowed(body,['id']);
      return await store.reviewStep(ctx,uuid(body.id),'in_review')??missing();
    }
    allowed(body,['id','outcome']);
    if(body.action!=='outcome'||!['resolved','not_resolved','intervention'].includes(body.outcome))bad();
    return await store.reviewStep(ctx,uuid(body.id),body.outcome)??missing();
  }
  function audited(fn,workspace){
    return async (principal,body,scope)=>{
      try{return await fn(principal,body,scope)}
      catch(error){
        if(error instanceof Problem&&error.status===403&&validId(principal?.userId)){
          try{await store.denied(principal.userId,workspace)}catch{ /* Keep the original denial. */ }
        }
        throw error;
      }
    };
  }
  return {account,cockpit:audited(cockpit,'cockpit'),ministry:audited(ministry,'ministry'),
    reviews:policy?audited(reviews,'reviews'):null,requireConsent,recordRequest,mediaPolicy};
}
