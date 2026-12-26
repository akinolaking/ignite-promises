import { actionResponse } from './response-contracts.mjs';

// Build-time descriptions only. Request handlers still own authorization and validation.
// Required fields are listed first. A trailing ? denotes a conditional or optional field.
const invitations={acceptInvite:'id induction',declineInvite:'id'};
export const actions={
  prayerBoard:{board:'',submit:'id intention category confirmed notify',revise:'id intention confirmed',withdraw:'id',close:'id',
    answered:'id date testimony close',undo:'id',applyWarrior:'conduct safeguarding',withdrawWarrior:'',
    reply:'id replyId prayer refs confirmed',reviseReply:'id prayer refs confirmed',finish:'id',link:'id linkId',report:'id reason',
    decisionLoad:'',decisionSave:'date confirmed',decisionDelete:'',salvationFollowup:'id message window confirmed',withdrawFollowup:'id'},
  prayerBoardStaff:{approveWarrior:'id checked',revokeWarrior:'id',approveRequest:'id checked',returnRequest:'id reason',pin:'id',unpin:'id',expire:'id',
    approveReply:'id checked',returnReply:'id reason',declineReply:'id',resolveReport:'id',assignFollowup:'id recipient checked'},
  prayerShares:{share:'link requestKey text confirmed',revoke:'id'},
  staffMembers:{suspend:'id confirmation',restore:'id confirmation'},
  faith:{follow:'id',unfollow:'id',save:'id',unsave:'id'},
  faithEditorial:{grant:'id',revoke:'id',draft:'id? requestId? resource',submit:'id? requestId? resource',publish:'id rights reviewed',reject:'id',retire:'id',feature:'id slot'},
  today:{follow:'id',unfollow:'id',save:'id',unsave:'id',voteUp:'id',voteDown:'id',clearVote:'id'},
  todayEditorial:{claim:'',invite:'name email ministry avatar?',submit:'contributorId title days',publish:'id start isDefault reviewed rights',revise:'id expectedReflection reflection reviewed rights',retire:'id',revoke:'id'},
  account:{pause:'',resume:'',deleteRequest:'',deleteConfirm:'challenge confirmation'},
  partners:{
    invite:'name',accept:'name token',decline:'token',verify:'id code',stop:'id? ownerId?',
    quiet:'',return:'',ack:'id',block:'id',unblock:'id',clear:'id',ghost:'id?',visible:'id?',revoke:'id',
    prepare:'id moodId confirmedAt scope',share:'id moodId confirmedAt scope token',
    pray:'id moment',check:'id moment',call:'id moment',reschedule:'id moment at',acceptCall:'id moment',declineCall:'id moment'
  },
  live:{
    rooms:'',create:'title requestId? startsAt? pass? hostLabel? moodId?',resume:'code',end:'code',
    join:'code token pass?',share:'code token theme',depart:'code token',report:'code token reason',
    quality:'code token metrics',cancelAudioWait:'code token',approveGuest:'code listener',rotatePass:'code pass',
    delegate:'code token mayEnd mayCue? listener?',revokeRole:'code',acceptRole:'code token seat?',roleInfo:'code seat?',
    removeListener:'code listener seat?',removeGuest:'code listener seat?',lock:'code',unlock:'code',haltAudio:'code seat?',
    delegateEnd:'code seat?',cue:'code moodId caption? seat?',broadcast:'code stream',audience:'code stream',stopAudio:'code stream',
    offer:'code stream listener sdp',listen:'code token stream? listener? queue?',answer:'code token stream listener sdp',
    leaveAudio:'code token stream listener',connected:'code token stream listener',openRelay:'code licensed mode?',renewRelay:'code stream licensed',closeRelay:'code stream?',
    relayProbe:'code stream token'
  },
  operations:{
    consent:'version accepted privacy training',withdraw:'id',concern:'id consent reason evidence',appeal:'id consent',
    care:'requestId minister message consent adult language? window?',reroute:'id requestId minister message consent adult language? window?',
    followup:'id requestId minister message consent adult',report:'requestId prayer ref model reason consent'
  },
  reviews:{assign:'id reviewer reason',start:'id',outcome:'id outcome'},
  cockpit:{...invitations,staffQueue:'scope',returnApplication:'id reason',invite:'user scope name ministry? verified checked days? application?',
    offboard:'id',stop:'handle reason',reviewLive:'id',control:'provider enabled',reviewResource:'id status rights? accessible?',
    revoke:'reviewer',flag:'id',resolve:'id outcome',resolveConcern:'id',claimAlert:'id',promptHandover:'id',
    incident:'category priority trace?',claimIncident:'id',resolveIncident:'id resolution'},
  ministry:{...invitations,application:'',apply:'name ministry proof conduct training',cancelApplication:'id',submitResource:'title content',
    accept:'id',close:'id',reply:'id reply',escalate:'id',returnCase:'id'}
};
const instructions={
  prayerBoard:'Authenticated owner or approved adult volunteer. Anonymous intentions and prayers require human moderation. Never include contact details. An idempotent UUID identifies each submission. Private decisions are backed up only with explicit consent.',
  prayerBoardStaff:'Verified administrator with recent factor. Moderation publishes only exact author-confirmed text; return changes for author approval. No direct access to member journals or private belief records.',
  prayerShares:'Member-only explicit sharing with a currently verified prayer partner for 24 hours. No private journal is submitted. Revocation remains available without renewed consent.',
  staffMembers:'Super administrator only. Recent verification required. Protected admin accounts cannot be suspended.',
  faith:'Only signed-in members save resources or follow contributors. Public reading does not require sign-in.',
  faithEditorial:'Recent MFA and an approved contributor grant or super administrator role are required.',
  today:'Signed-in members can follow contributors, save and privately rate a delivered card. Public reads use scope=public.',
  todayEditorial:'Staff and contributors must use fresh MFA for writes. Only administrators publish, schedule, invite or revoke.',
  account:'The account owner uses a recent session for deletion. Request a new single-use challenge before confirming. A retried deletion may require a new challenge.',
  partners:'Use the member session. Pro starts a partnership. Confirm the recipient separately. A single-use prepared token binds sharing to the selected feeling and timestamp. Protective actions remain available without a subscription.',
  live:'Host actions use Clerk. Co-hosts require an active delegated seat. Guests stay anonymous with a room-bound token. Reuse the create requestId and the same listener token on connection retries. Keep passes and tokens out of URLs.',
  operations:'The owner must accept current notices before requesting support. Keep the same requestId on retry. The recipient and explicit consent are specific to each request.',
  reviews:'Requires a verified assignment and second factor. Re-read the authorised queue after a conflict.',
  cockpit:'Requires a current staff assignment and recent second factor. Access depends on role. Re-read after a conflict. Never assume a repeated action succeeded.',
  ministry:'Requires a recent second factor. Applicants may manage their own application. Only a verified, assigned minister may reply. Refresh the case after a status conflict.'
};
const boolean=new Set('accepted privacy training evidence adult consent verified enabled mayEnd mayCue licensed queue induction rights accessible conduct'.split(' '));
const integer=new Set(['confirmedAt','at','days']);
const writeOnly=new Set(['token','pass','code','seat','challenge','confirmation','sdp']);
function field(name,key){
  if(name==='prayerBoard'||name==='prayerBoardStaff'){
    if(['id','replyId'].includes(key))return {type:'string',format:'uuid'};
    if(['confirmed','conduct','safeguarding','checked'].includes(key))return {const:true};
    if(['notify','close'].includes(key))return {type:'boolean'};
    if(key==='date')return {type:['string','null'],format:'date'};
    if(key==='refs')return {type:'array',maxItems:5,uniqueItems:true,items:{type:'string',pattern:'^scripture:(WEB|BSB|LSV|FBV):[1-3A-Z]{3}:\\d{1,3}:\\d{1,3}:\\d{1,3}$'}};
    if(key==='category')return {enum:['general','health','family','faith','work','gratitude']};
    if(key==='window')return {enum:['Morning','Afternoon','Evening','Any']};
    if(key==='linkId')return {type:'string',pattern:'^[-a-zA-Z0-9]{1,80}$'};
    if(key==='recipient')return {type:'string',pattern:'^user_[a-zA-Z0-9_]{1,100}$'};
    return {type:'string',maxLength:{intention:800,prayer:1600,reason:300,testimony:500,message:800}[key]||800};
  }
  if(name==='prayerShares'){
    if(['id','link'].includes(key))return {type:'string',format:'uuid'};
    if(key==='requestKey')return {type:'string',pattern:'^[a-zA-Z0-9-]{1,80}$'};
    if(key==='text')return {type:'string',minLength:1,maxLength:500};
    if(key==='confirmed')return {const:true};
  }
  if(name==='faith'||name==='faithEditorial'){
    if(['id','requestId'].includes(key))return {type:'string',format:'uuid'};
    if(key==='slot')return {enum:[null,'book-month','message-week','message-month']};
    if(['rights','reviewed'].includes(key))return {const:true};
    if(key==='resource')return {type:'object',required:['kind','title','summary','body','topic','references','rightsConfirmed'],additionalProperties:false,properties:{kind:{enum:['article','study','series','book','message']},title:{type:'string',maxLength:100},summary:{type:'string',maxLength:240},body:{type:'string',maxLength:3000},topic:{type:'string',maxLength:60},references:{type:'array',maxItems:8,items:{type:'string',maxLength:100}},sourceUrl:{type:'string'},sourceTitle:{type:'string'},sourceAuthor:{type:'string'},cover:{type:'string'},rightsConfirmed:{const:true}}};
  }
  if(name==='today'||name==='todayEditorial'){
    if(['id','contributorId'].includes(key))return {type:'string',format:'uuid'};
    if(key==='start')return {type:'string',format:'date'};
    if(key==='isDefault')return {type:'boolean'};
    if(['rights','reviewed'].includes(key))return {const:true};
    if(['reflection','expectedReflection'].includes(key))return {type:'string',maxLength:4500};
    if(key==='days'){const limits={topic:44,title:72,reference:90,scripture:1800,excerpt:250,reflection:4500,prayer:500,sourceUrl:250,sourceTitle:180,sourceSpeaker:120,sourceNote:200};return {type:'array',minItems:7,maxItems:7,items:{type:'object',required:['topic','title','reference','scripture','excerpt','prayer'],additionalProperties:false,properties:Object.fromEntries(Object.entries(limits).map(([k,maxLength])=>[k,{type:'string',maxLength}]))}};}
  }
  if(name==='reviews'){
    if(key==='id')return {type:'string',format:'uuid'};
    if(key==='reason')return {enum:['boundaries','pressure','conduct','other']};
    if(key==='outcome')return {enum:['resolved','not_resolved','intervention']};
  }
  if(['accepted','privacy','adult','consent','licensed','induction','verified','conduct','queue'].includes(key))return {const:true};
  if(boolean.has(key))return {type:'boolean'};
  if(integer.has(key))return {type:'integer'};
  if(key==='metrics'){
    const required=['delay','stalls','stalled','heard','loss','reconnects'];
    return {type:'object',required,additionalProperties:false,properties:Object.fromEntries(
      required.map(field=>[field,{type:'integer',minimum:0,maximum:10800000}]))};
  }
  if(key==='confirmation')return name==='staffMembers'?{enum:['SUSPEND','RESTORE']}:{const:'DELETE'};
  if(key==='code'&&name==='live')return {type:'string',pattern:'^[A-Za-z0-9]{6}$'};
  if(key==='pass')return {type:'string',pattern:'^[a-fA-F0-9]{12}$',writeOnly:true};
  if(key==='mode'&&name==='live')return {const:'phone'};
  if(['stream','listener','requestId'].includes(key)&&!(name==='live'&&key==='requestId'))return {type:'string',format:'uuid'};
  if(key==='startsAt')return {type:['string','null'],format:'date-time'};
  if(key==='sdp')return {type:'string',maxLength:16384,writeOnly:true};
  if(['moodId','theme','hostLabel','caption'].includes(key))return {type:['string','null']};
  if(key==='checked')return {type:'boolean'};
  return {type:'string',...(writeOnly.has(key)?{writeOnly:true}:{})};
}
function attach(name,action,schema){
  const {schema:response,access,retry}=actionResponse(name,action);
  return {...schema,'x-promises-response':response,'x-promises-access':access,'x-promises-retry':retry};
}
export function forAction(name){
  if(name==='billing')return {description:'Use the server-defined plan. Refresh billing state before repeating a checkout.',
    oneOf:['stripe','paystack','manage','playIntent','playVerify'].map(action=>{
      const provider=['stripe','paystack'].includes(action);
      const fields=provider?{provider:{const:action}}:{action:{const:action},...(action==='playVerify'&&{purchaseToken:{type:'string',writeOnly:true}})};
      return attach(name,action,{title:action,type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false});
    })};
  if(!Object.hasOwn(actions,name))return;
  return {description:instructions[name],oneOf:Object.entries(actions[name]).map(([a,fields])=>{
    const properties={action:{const:a}},required=['action'];
    for(const key of fields.split(' ').filter(Boolean)){
      const fieldName=key.replace(/\?$/,'');
      properties[fieldName]=field(name,fieldName);
      if(key===fieldName)required.push(key);
    }
    const constraints=name==='live'&&a==='listen'?{oneOf:[
      {not:{anyOf:[{required:['stream']},{required:['listener']}]}},
      {required:['stream','listener'],not:{required:['queue']}}
    ]}:{};
    return attach(name,a,{type:'object',title:a,additionalProperties:false,properties,required,...constraints});
  })};
}
