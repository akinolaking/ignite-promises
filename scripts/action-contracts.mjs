// Build-time descriptions only. Request handlers still own authorization and validation.
// Required fields are listed first. A trailing ? denotes a conditional or optional field.
const invitations={acceptInvite:'id induction',declineInvite:'id'};
export const actions={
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
    delegateEnd:'code seat?',cue:'code moodId caption? seat?',broadcast:'code',audience:'code stream',stopAudio:'code stream',
    offer:'code stream listener sdp',listen:'code token stream? listener? queue?',answer:'code token stream listener sdp',
    leaveAudio:'code token stream listener',connected:'code token stream listener',openRelay:'code licensed',closeRelay:'code',
    relayProbe:'code stream token'
  },
  operations:{
    consent:'version accepted privacy training',withdraw:'id',concern:'id consent reason evidence',appeal:'id consent',
    care:'requestId minister message consent adult language? window?',reroute:'id requestId minister message consent adult language? window?',
    followup:'id requestId minister message consent adult',report:'requestId prayer ref model reason consent'
  },
  cockpit:{...invitations,returnApplication:'id reason',invite:'user scope name ministry? verified checked days? application?',
    offboard:'id',stop:'handle reason',reviewLive:'id',control:'provider enabled',reviewResource:'id status rights? accessible?',
    revoke:'reviewer',flag:'id',resolve:'id outcome',resolveConcern:'id',claimAlert:'id',promptHandover:'id',
    incident:'category priority trace?',claimIncident:'id',resolveIncident:'id resolution'},
  ministry:{...invitations,application:'',apply:'name ministry proof conduct training',cancelApplication:'id',submitResource:'title content',
    accept:'id',close:'id',reply:'id reply',escalate:'id',returnCase:'id'}
};
const instructions={
  account:'The account owner uses a recent session for deletion. Request a new single-use challenge before confirming. A retried deletion may require a new challenge.',
  partners:'Use the member session. Pro starts a partnership. Confirm the recipient separately. A single-use prepared token binds sharing to the selected feeling and timestamp. Protective actions remain available without a subscription.',
  live:'Host actions use Clerk. Co-hosts require an active delegated seat. Guests stay anonymous with a room-bound token. Reuse the create requestId and the same listener token on connection retries. Keep passes and tokens out of URLs.',
  operations:'The owner must accept current notices before requesting support. Keep the same requestId on retry. The recipient and explicit consent are specific to each request.',
  cockpit:'Requires a current staff assignment and recent second factor. Access depends on role. Re-read after a conflict. Never assume a repeated action succeeded.',
  ministry:'Requires a recent second factor. Applicants may manage their own application. Only a verified, assigned minister may reply. Refresh the case after a status conflict.'
};
const boolean=new Set('accepted privacy training evidence adult consent verified enabled mayEnd mayCue licensed queue induction rights accessible conduct'.split(' '));
const integer=new Set(['confirmedAt','at','days']);
const writeOnly=new Set(['token','pass','code','seat','challenge','confirmation','sdp']);
function field(name,key){
  if(boolean.has(key))return {type:'boolean'};
  if(integer.has(key))return {type:'integer'};
  if(key==='metrics')return {type:'object',required:['delay','stalls','stalled','heard','loss','reconnects'],additionalProperties:{type:'integer',minimum:0,maximum:10800000}};
  if(key==='confirmation')return {const:'DELETE'};
  if(key==='code'&&name==='live')return {type:'string',pattern:'^[A-Za-z0-9]{6}$'};
  if(key==='pass')return {type:'string',pattern:'^[a-fA-F0-9]{12}$',writeOnly:true};
  if(key==='sdp')return {type:'string',maxLength:16384,writeOnly:true};
  if(['moodId','startsAt','theme','hostLabel','caption','trace','window','language','ministry'].includes(key))return {type:['string','null']};
  if(key==='checked')return {type:'boolean'};
  return {type:'string',...(writeOnly.has(key)?{writeOnly:true}:{})};
}
export function forAction(name){
  if(!Object.hasOwn(actions,name))return;
  return {description:instructions[name],oneOf:Object.entries(actions[name]).map(([a,fields])=>{
    const properties={action:{const:a}},required=['action'];
    for(const key of fields.split(' ').filter(Boolean)){
      const fieldName=key.replace(/\?$/,'');
      properties[fieldName]=field(name,fieldName);
      if(key===fieldName)required.push(key);
    }
    return {type:'object',title:a,additionalProperties:false,properties,required};
  })};
}
