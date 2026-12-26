// These schemas describe the wire responses. The application remains the
// authority for permissions and returned data. Optional properties let older
// clients keep reading the same object while features are added.
export const text={type:'string'};
export const flag={type:'boolean'};
export const count={type:'integer',minimum:0};
export const timestamp={type:'string',format:'date-time'};
export const day={type:'string',format:'date'};
export const uuid={type:'string',format:'uuid'};
const code={type:'string',pattern:'^[A-Z0-9]{6}$'};
const url={type:'string',format:'uri'};
const choice=(...values)=>({enum:values});
const list=items=>({type:'array',items});
const either=(...anyOf)=>({anyOf});
const nullable=item=>either(item,{type:'null'});
export function record(properties,optional=[]) {
  return {type:'object',properties,required:Object.keys(properties).filter(key=>!optional.includes(key))};
}
const nonempty=(name,schema=flag)=>record({[name]:schema});
const acknowledgement=nonempty('ok',{const:true});
const identifier=nonempty('id',uuid);
const state=record({id:uuid,status:text});
const choiceWords=choice('KJV','NKJV','AMP','TPT','NIV');
const offlineEdition=choice('BSB','WEB','LSV','FBV');
const scope=choice('minister','technical','safeguarding','reviewer');
const access={proEnabled:flag,adFree:flag,billingEnabled:flag,access:choice('included','subscription','free','unavailable'),proUntil:timestamp,factorAge:count};
export const profile=record({name:{...text,maxLength:80},age:{type:'integer',minimum:1,maximum:120},
  gender:choice('male','female','undisclosed'),country:nullable({type:'string',pattern:'^[A-Z]{2}$'}),scene:choice('blue','night','green','purple'),tradition:text,translation:choiceWords,scriptureEdition:offlineEdition,
  goal:{type:'integer',minimum:1,maximum:7},personalise:flag,showScore:flag},
  ['name','age','gender','country','scene','tradition','translation','scriptureEdition','goal','personalise','showScore']);
export const journalContext=record({moodIds:{...list(text),minItems:1,maxItems:4,uniqueItems:true},ownFeeling:{...text,maxLength:60},
  translation:choiceWords,prayer:{...text,minLength:1,maxLength:700},source:choice('Guided prayer','On-device AI draft','Your own words'),scriptureEdition:offlineEdition,scriptureRevision:text},['ownFeeling','scriptureEdition','scriptureRevision']);
export const entry=record({id:uuid,moodId:text,day,ref:text,reflection:text,context:nullable(journalContext),createdAt:timestamp,
  revision:{type:'string',pattern:'^[a-f0-9]{64}$'}},['context','revision']);
const member=record({...access,sync:flag,journalLimit:count,profile,history:list(entry),nextBefore:nullable(day),
  lockedCount:count,entryRevisions:flag,profileCountry:flag},['proEnabled','proUntil','factorAge','entryRevisions','profileCountry']);
const presentedPassage=record({id:text,ref:text,verse:text,version:text,edition:offlineEdition,attribution:text});
const room=record({code,title:text,moodId:nullable(text),admissionRequired:flag,scheduled:flag,
  restricted:flag,passUntil:timestamp,needsPass:flag,pendingApproval:flag,visitor:uuid,caption:text,hostLabel:text,
  startsAt:nullable(timestamp),expiresAt:timestamp,ended:flag,total:count,counts:{type:'object',additionalProperties:count},
  guestLimit:nullable(count),locked:flag,admitted:flag,waiting:flag,position:count,relayAvailable:flag,
  relayActive:flag,phoneRelayAvailable:flag,relayResume:flag,playback:url,passage:presentedPassage},
  ['admissionRequired','scheduled','restricted','passUntil','needsPass','pendingApproval','visitor','caption','hostLabel',
    'startsAt','guestLimit','locked','admitted','waiting','position','playback','relayAvailable','relayActive','phoneRelayAvailable','relayResume','passage']);
const gatherings=nonempty('rooms',list(record({code,title:text,startsAt:nullable(timestamp),endedAt:nullable(timestamp),
  expiresAt:timestamp,restricted:flag,released:count,played:count},['released','played'])));
const liveQuality=record({present:count,started:count,withinFive:count,reconnects:count,loss:count,stalls:count,stalled:count,heard:count,waitingAudio:count});
const moderators=record({code,listeners:list(uuid),guests:list(uuid),pending:list(uuid),quality:liveQuality,
  mayCue:flag,waiting:count,locked:flag,mayEnd:flag,accepted:flag,onAir:flag});
const departure=record({code,ok:{const:true}});
const rtc=record({iceServers:list(record({urls:text,username:text,credential:text})),iceTransportPolicy:choice('relay')},['iceTransportPolicy']);
const connected=record({stream:uuid,listener:uuid,offer:nullable(text),rtc},['rtc']);
const relay=record({code,url,password:{...text,description:'Short-lived publisher credential. Treat as secret. Never put it in the URL.'}});
const stoppedRelay=record({ok:{const:true},cleared:flag},['cleared']);
const consent=record({version:text,training:flag,updatedAt:timestamp});
const resource=record({id:uuid,title:text,content:text});
const caseRow=record({id:uuid,status:text,kind:choice('care','report'),reply:nullable(text),message:nullable(text),createdAt:timestamp,
  updatedAt:timestamp,minister:text,recipientKey:text,needsHandover:flag,mayAppeal:flag,stopped:flag,reviewed:flag,
  appealed:flag,outcome:nullable(text),turns:nullable(list(record({message:text,reply:nullable(text)},['reply'])))},
  ['minister','recipientKey','turns']);
const memberOperations=record({version:text,consent:nullable(consent),requests:list(caseRow),resources:list(resource),
  ministers:list(record({key:text,name:text,ministry:text})),
  workspaces:{...list(choice('ministry','technical','safeguarding','reviewer')),uniqueItems:true},
  ministryInvitation:flag},['workspaces','ministryInvitation']);
const invite=record({id:uuid,scope,name:text,ministry:nullable(text),accepted:nullable(timestamp),days:count,expires:timestamp});
const technical=record({role:choice('technical'),incidents:list(record({id:uuid,category:text,priority:text,opened:timestamp,claimed:flag,
  mine:nullable(flag),trace:nullable(uuid)})),health:list(record({route:text,total:count,denied:count,ok:count,failures:count,throttled:count,p95:count})),
  events:list(record({at:timestamp,id:uuid,route:text,method:text,status:count,ms:count}))});
const reviewerCase=record({id:uuid,status:text,payload:record({prayer:text,ref:text,model:text,reason:text},['prayer','ref','model','reason'])},['payload']);
const safeguardingAlert=record({id:uuid,status:text,opened:timestamp,escalated:nullable(timestamp),claimed:nullable(timestamp),
  mine:nullable(flag),prompted:nullable(timestamp),concern:nullable(text),evidence:nullable(text),due:timestamp});
const groupedCounts=nullable({type:'object',additionalProperties:count});
const cockpit=either(record({role:choice('admin'),metrics:record({members:count,entries:count,rooms:count,reports:count,
  observed:timestamp}),audit:list(record({at:timestamp,actor:text,role:text,event:text,subject:nullable(text)})),
  health:technical.properties.health,events:technical.properties.events,incidents:technical.properties.incidents,
  alerts:list(safeguardingAlert),rooms:list(record({handle:text,title:text},['title'])),resources:list(record({id:uuid,title:text,status:text})),
  staff:list(record({reviewer:text,expiresAt:timestamp})),
  applications:list(record({id:uuid,name:text,ministry:text})),assignments:list(invite),trends:record({consents:count,waiting:count,flagged:count,readings:groupedCounts,
    drafts:groupedCounts,models:groupedCounts,activity:list(record({day,first:count,saves:count,rooms:count}))}),controls:list(record({provider:text,enabled:flag,changed:timestamp},['changed'])),liveReports:list(record({id:uuid,reason:text,handle:nullable(text),title:nullable(text),at:timestamp}))}),
  technical,record({role:choice('reviewer'),cases:list(reviewerCase)}),record({role:choice('safeguarding'),alerts:list(safeguardingAlert)}),
  record({role:choice('invited'),invitation:invite}));
const ministry=either(nonempty('invitation',invite),record({cases:list(record({id:uuid,status:text,message:nullable(text),
  reply:nullable(text),language:nullable(text),window:nullable(text)},['reply','language','window'])),resources:list(record({id:uuid,title:text,status:text}))}));
const providers=['stripe','paystack','googleplay'];
const billing=record({mode:choice('test','live'),liveCheckout:flag,amount:count,currency:choice('USD'),interval:choice('month'),
  plan:choice('free','pro'),pending:flag,pendingProvider:nullable(choice(...providers)),ready:flag,providers:list(choice('stripe','paystack')),
  manager:nullable(choice(...providers,'clerk')),retry:flag,state:text,awaitingEvent:flag,until:nullable(timestamp),endsAtPeriod:flag,
  conflict:flag,secondaryManager:nullable(choice('clerk'))},['liveCheckout','retry','state','awaitingEvent','until','endsAtPeriod','conflict','secondaryManager']);
const media=record({sources:record({scripture:choice('youversion','catalogue'),music:choice('spotify','catalogue')}),bibleUrl:url,ref:text,
  verse:text,version:text,attribution:text,song:text,artist:text,spotifyUrl:url,
  durationMs:{type:'integer',minimum:1,description:'Spotify track duration. Omitted for unverified catalogue links.'}},['durationMs']);
const chapter=record({ref:text,title:text,version:choice('WEB'),attribution:text,text});
const onlineEntitlement=record({edition:choice('NKJV'),available:flag});
const onlineAccess=record({edition:choice('NKJV'),available:flag,onlineOnly:{const:true}});
const onlinePassage=record({version:choice('NKJV'),id:text,reference:text,verse:text,attribution:text,offline:{const:false},shareAllowed:{const:false},presentationAllowed:{const:false}});
const link=record({linkId:uuid,id:uuid,name:nullable(text),owner:flag,pending:flag,expiresAt:timestamp,unverified:flag,
  verificationCode:nullable(text),ghost:flag,noticeId:nullable(uuid),seenAt:nullable(timestamp),feeling:nullable(text),
  sharedAt:nullable(timestamp),sharedUntil:nullable(timestamp),weekUntil:nullable(timestamp),moment:nullable(uuid),prayed:flag,
  asked:flag,callState:nullable(text),callAt:nullable(timestamp)});
const safeLink=record(Object.fromEntries(['linkId','id','name','owner','pending'].map(key=>[key,link.properties[key]])));
const passports=either(record({links:list(link),blocks:list(record({id:uuid,label:text,blockedAt:timestamp})),quiet:flag},['quiet']),
  record({links:list(safeLink),blocks:{...list({type:'object'}),maxItems:0},quiet:flag,consentRequired:{const:true}}));
const reviewState=choice('assigned','in_review','resolved','not_resolved','intervention');
const reviews=record({role:choice('independent','admin','safeguarding'),reviewers:list(record({key:text,name:text})),
  cases:list(record({id:uuid,status:reviewState,level:choice(2,3),reason:choice('boundaries','pressure','conduct','other'),
    timeline:list(record({status:reviewState,at:timestamp})),liaison:record({name:text,email:text})}))});
const todayContent={topic:text,title:text,reference:text,scripture:text,excerpt:{type:'string',maxLength:250},reflection:{type:'string',maxLength:4500},prayer:text,sourceUrl:nullable(text),sourceTitle:nullable(text),sourceSpeaker:nullable(text),sourceNote:nullable(text)};
const devotional=record({...todayContent,id:uuid,day:text,contributorId:uuid,contributor:text,ministry:text,avatar:nullable(text),series:text,isDefault:flag},['reflection']);
const contributor=record({id:uuid,name:text,ministry:text,avatar:nullable(text),active:flag,claimed:flag,editorial:flag},['active','claimed','editorial']);
const todayVote=record({id:uuid,direction:choice('up','down')});
const todayVoteExport=record({votes:list(todayVote),next:nullable(uuid)});
const todayFeed=record({today:text,start:text,slots:list(record({day:text,locked:flag,card:nullable(devotional)})),contributors:list(contributor),followed:list(uuid),saved:list(record({...devotional.properties,savedAt:timestamp},['reflection'])),votes:list(todayVote)},['votes']);
const todayEditorial=record({role:choice('admin','contributor','invitee'),invited:flag,contributors:list(contributor),series:list(record({id:uuid,contributorId:uuid,title:text,status:text,start:nullable(text),isDefault:flag,days:list(record({...todayContent,id:uuid},['reflection','id']))})),audit:list(record({actor:text,event:text,subject:uuid,at:timestamp})),insights:list(record({cardId:uuid,seriesId:uuid,position:count,up:nullable(count),down:nullable(count)}))},['invited','audit','insights']);
const faithMetadata=record({kind:choice('article','study','series','book','message'),summary:text,topic:text,references:list(text),sourceUrl:text,sourceTitle:text,sourceAuthor:text,cover:text,rightsConfirmed:flag},['kind','summary','topic','references','sourceUrl','sourceTitle','sourceAuthor','cover','rightsConfirmed']);
const faithFeed=record({items:list(record({id:uuid,title:text,body:text,metadata:faithMetadata,contributorId:nullable(uuid),author:text,avatar:nullable(text),publishedAt:nullable(timestamp),featured:nullable(text)})),bookmarks:list(uuid),followed:list(uuid),canAuthor:flag});
const faithEditorial=record({role:choice('admin','contributor'),items:list(record({id:uuid,title:text,body:text,metadata:faithMetadata,status:text,editorial:flag,mine:flag,featured:nullable(text),featureUntil:nullable(day),author:nullable(text)})),contributors:list(record({id:uuid,name:text,approved:flag}))});
const staffMfa=record({state:choice('verified','unavailable','unassigned','send'),factorAge:count,method:choice('clerk_email_code','clerk_mfa')},['factorAge','method']);
const notificationId={type:'string',pattern:'^[a-f0-9]{64}$'};
const notificationInbox=record({items:list(record({id:notificationId,kind:choice('checkin','care','partnerShare','partnerCheck','partnerCall','partnerPrayer','boardPrayer'),at:timestamp,read:flag,title:text,detail:text,destination:choice('journey','requests','partners','prayerBoard'),thread:uuid},['thread'])),unread:count,next:nullable(notificationId)});
const staffMembers=record({total:count,offset:count,users:list(record({id:text,name:text,email:nullable(text),verified:flag,banned:flag,locked:flag,selfPaused:flag,createdAt:count,lastSignInAt:nullable(count),protected:flag,country:nullable({type:'string',pattern:'^[A-Z]{2}$'}),nameSource:choice('profile')},['country','nameSource']))});
const prayerShare=record({id:uuid,linkId:uuid,mine:flag,name:text,requestKey:nullable(text),text:{...text,maxLength:500},sharedAt:timestamp,expiresAt:timestamp});
const prayerRecord=record({id:text,title:{...text,maxLength:100},body:{...text,maxLength:500},created:day,updated:day,
  answered:nullable(day),testimony:{...text,maxLength:500},updates:{...list(record({day,text:{...text,maxLength:400}})),maxItems:8}});
export const spiritualData=record({prayers:{...list(prayerRecord),maxItems:40},plans:{...list(record({
  practice:choice('Scripture','Prayer','Reflection'),days:{...list({type:'integer',minimum:1,maximum:7}),minItems:1,maxItems:7},
  time:{type:'string',pattern:'^(?:[01]\\d|2[0-3]):[0-5]\\d$'},remind:flag,paused:flag,snoozedUntil:nullable({type:'integer'})
})),maxItems:3},activity:{...list(record({kind:choice('Scripture','Prayer','Reflection','Quiet time'),day})),maxItems:1464},insights:flag});
const spiritualState=record({data:nullable(spiritualData),revision:either(uuid,{const:'new'})});
const feedbackItem=record({id:uuid,category:choice('improvement','issue','general'),message:nullable(text),replyAllowed:flag,status:choice('new','acknowledged','planned','resolved','closed','withdrawn'),reply:nullable(text),createdAt:timestamp,updatedAt:timestamp,hadScreenshot:flag});
const feedbackStaffItem=record({...feedbackItem.properties,build:nullable(text),platform:nullable(text),screen:nullable(text),priority:choice('low','normal','high'),assigned:flag,screenshot:nullable(text),screenshotType:nullable(text),incidentId:nullable(uuid)});
const boardAck=record({saved:{const:true},id:uuid},['id']);
const boardRef=list(text);
const boardReply=record({id:uuid,prayer:text,refs:boardRef,deliveredAt:timestamp,finishedAt:nullable(timestamp),linkedId:nullable(text),reported:flag});
const boardRequest=record({id:uuid,intention:text,category:text,status:text,correction:nullable(text),notify:flag,createdAt:timestamp,expiresAt:timestamp,answered:nullable(day),testimony:nullable(text),replies:list(boardReply)});
const boardHome=record({requests:list(boardRequest),warrior:nullable(record({id:uuid,status:text,expiresAt:timestamp})),canRespond:flag});
const boardList=record({board:list(record({id:uuid,category:text,intention:text,expiresAt:timestamp,pinned:flag})),replies:list(record({id:uuid,request:uuid,prayer:text,refs:boardRef,status:text,correction:nullable(text)}))});
const boardQueue=record({requests:list(record({id:uuid,intention:text,category:text,status:text,correction:nullable(text),approvedText:nullable(text),pinned:flag,expiresAt:timestamp})),
 replies:list(record({id:uuid,request:uuid,intention:nullable(text),prayer:text,refs:boardRef,status:text,report:nullable(text),reportResolved:flag})),
 warriors:list(record({id:uuid,status:text,createdAt:timestamp,expiresAt:timestamp})),followups:list(record({id:uuid,message:text,window:text,createdAt:timestamp})),ministers:list(record({id:text,name:text,ministry:text}))});
const decisionState=record({milestone:nullable(record({date:nullable(day),recorded:{const:true}})),followups:list(record({id:uuid,status:text,window:text,createdAt:timestamp,caseStatus:nullable(text)}))});
const publicResponses={
  prayerBoard:{GET:boardHome},prayerBoardStaff:{GET:boardQueue},
 feedback:{GET:either(record({items:list(record({...feedbackItem.properties,build:nullable(text),platform:nullable(text),screen:nullable(text)},['build','platform','screen'])),next:nullable(count)}),record({screenshot:text,type:choice('image/png','image/jpeg')})),POST:record({item:feedbackItem})},
 feedbackStaff:{GET:record({items:list(feedbackStaffItem),next:nullable(count)}),POST:either(record({item:feedbackStaffItem}),record({removed:count}))},
  notifications:{GET:notificationInbox,POST:notificationInbox},
  prayerShares:{GET:record({shares:{...list(prayerShare),maxItems:100}})},
  spiritualState:{GET:spiritualState,POST:spiritualState,DELETE:spiritualState},
  staffMembers:{GET:staffMembers},
  staffMfa:{GET:staffMfa},
  today:{GET:either(todayFeed,todayVoteExport)},todayEditorial:{GET:todayEditorial},
  faith:{GET:faithFeed},faithEditorial:{GET:faithEditorial},
  reviews:{GET:reviews},
  config:{GET:record({clerkPublishableKey:text,generated:flag,profileCountry:flag,profileNameSync:flag},['generated','profileCountry','profileNameSync'])},
  me:{GET:either(record(access,['proEnabled','proUntil','factorAge']),member),PUT:nonempty('profile',profile)},
  entries:{POST:entry,DELETE:nonempty('deleted',{const:true})},
  live:{GET:room},media:{GET:either(media,chapter,onlineEntitlement,onlineAccess,onlinePassage)},
  billing:{GET:either(billing,record({plan:choice('pro','free'),readOnly:{const:true}}))},
  stripeWebhook:{POST:nonempty('received',{const:true})},paystackWebhook:{POST:nonempty('received',{const:true})},
  partners:{GET:passports},operations:{GET:memberOperations},cockpit:{GET:cockpit},ministry:{GET:ministry}
};

const roundtrip='Read current state first. After a timeout or 409, refresh before deciding whether to submit again.';
const safeRead='Read again after transient failure or the Retry-After delay.';
const retryExact='Retry only the same payload with the original requestId. Use a new requestId for a changed draft.';
const rights='Verified member. The current notice and action-specific confirmation are enforced.';
const host='Signed-in owner of this Live room.';
const moderator='Signed-in Live owner or admitted, currently delegated co-host with permission for this action.';
const listener='Anonymous participant with the same room-bound token.';
const actions={};
function add(route,names,schema,access,retry=roundtrip) {
  const index=actions[route]??={};
  for(const name of names.split(' ')){
    if(Object.hasOwn(index,name))throw Error('Duplicate response contract '+route+'/'+name);
    index[name]={schema,access,retry};
  }
}
add('prayerShares','share',record({shared:{const:true},id:uuid}),'Member submitting the explicitly reviewed text to a presently verified link.','Retry only the same approved text, link and local request key; refresh the current share state first.');
add('prayerShares','revoke',record({revoked:{const:true}}),'Either participant of the verified link; safe removal is available despite a notice or flag change.');
add('account','pause resume',nonempty('paused'),'Account owner. Resume requires a recent sign-in and fresh MFA when enabled.');
add('account','deleteRequest',record({challenge:text,retry:flag}),'Account owner with fresh sign-in, resolved billing and completed staff handover.',
  'Request one new challenge when the old confirmation could not be used. Only the newest challenge is applicable.');
add('account','deleteConfirm',record({deleted:flag,identityPending:flag},['identityPending']),'Same owner and fresh factors, with a valid challenge and DELETE confirmation.',
  'After a timeout or pending identity deletion, request the current confirmation state before retrying.');
for(const [name,schema,retry] of [
  ['invite',record({token:text,linkId:uuid}),roundtrip],['verify',nonempty('verified'),roundtrip],
  ['accept',record({accepted:flag,awaitingConfirmation:flag}),roundtrip],['decline',nonempty('declined'),'The same token can be declined again.'],
  ['stop',nonempty('stopped'),'A repeated stop can return 409 after the partnership has ended. Refresh the link list.'],
  ['quiet return',nonempty('quiet'),roundtrip],['ack block unblock clear revoke',nonempty('updated'),roundtrip],
  ['ghost visible',nonempty('ghost'),roundtrip],['prepare',nonempty('token',text),'Prepare again after a timeout and discard earlier single-use tokens.'],
  ['share',nonempty('shared'),'Re-read the partner state after a timeout. A prepared token is single-use.'],
  ['pray check call reschedule acceptCall declineCall',nonempty('updated'),roundtrip]
])add('partners',name,schema,
  ['invite','verify','ghost visible','prepare','share'].includes(name)?'Member with appropriate plan, accepted notice and confirmed link. Visibility can be restored on Free.':
  ['decline','stop','ack block unblock clear revoke','quiet return'].includes(name)?'Member. Before accepting notices, decline, stop, block, clear, revoke and quiet remain available.':rights,retry);
add('live','rooms',gatherings,host,safeRead);
add('live','create',room,host,'Supply a requestId, then retry only that identifier and the exact same session settings. Without a requestId the server generates a new key.');
add('live','resume',room,host,safeRead);
add('live','end',room,host,'Refresh the room following an uncertain response. Repeating the same close cannot create a gathering.');
add('live','join',room,listener,'Renew the same admission with the same room and participant token. Never generate another token for a heartbeat.');
add('live','share',room,listener,'The same admission token replaces or withdraws its theme. Keep the intended theme unchanged on retry.');
add('live','depart cancelAudioWait',departure,listener,'Reuse the same room and token. Refresh admission before starting another action.');
add('live','report',departure,listener,'Reuse the same room and token. The report is deduplicated for that participant in this room.');
add('live','quality',departure,listener,'Send the latest cumulative counters for this participant, not a sum of several retries.');
add('live','roleInfo',moderators,moderator,safeRead);
add('live','approveGuest lock unlock',moderators,host);
add('live','removeListener removeGuest haltAudio',moderators,moderator);
add('live','rotatePass',record({ok:{const:true},until:timestamp}),host,'Do not retry silently. A new pass invalidates pending requests.');
add('live','delegate revokeRole',acknowledgement,host,'Check current access first. Reissuing a delegate invitation replaces the previous invitation or role.');
add('live','acceptRole',moderators,moderator,'The invitation is single-use. Refresh roleInfo after an uncertain response.');
add('live','delegateEnd',nonempty('ended',{const:true}),moderator,'Refresh the room after an uncertain response.');
add('live','cue',record({ok:{const:true},code,passage:presentedPassage},['passage']),moderator);
add('live','broadcast',record({stream:uuid,limit:count,rtc}),host,'Reuse the original stream UUID. A different broadcaster or stream can return 409.');
add('live','audience',nonempty('listeners',list(record({id:uuid,answer:nullable(text)}))),host,'Poll the same stream to renew the direct audio stage.');
add('live','stopAudio',acknowledgement,host);
add('live','offer',acknowledgement,host,'Retry the same SDP and listener only during that negotiated stream; refresh audience if it expired.');
add('live','listen',either(connected,nonempty('audioWaiting',count)),listener,'Reuse the admission token and returned stream/listener identifiers. Honour queue position and wait or leave after conflict.');
add('live','answer connected leaveAudio',acknowledgement,listener,'Reuse the same stream, listener and admission token. Refresh or leave if the seat expired.');
add('live','openRelay',relay,'Live owner with Pro and explicit broadcast rights. Phone publishing additionally needs its deployment flag.',
  'Refresh after timeout. Opening creates a new publisher grant. Phone mode rejects another active publisher. Never retry an encoder replacement automatically.');
add('live','renewRelay',relay,'Verified owner of the exact current isolated phone stream, explicit rights and enabled Vercel reconnect gate.');
add('live','closeRelay',stoppedRelay,host,'Repeat only a targeted close with the original stream UUID. A stale targeted close returns cleared:false; the legacy close is not a safe blind retry.');
add('live','relayProbe',record({active:{const:true},revoked:list(uuid)}),'Self-hosted relay with a short-lived probe capability.',
  'Mint a new short-lived probe for each attempt. Stop fan-out when an active grant cannot be confirmed.');
add('operations','consent',consent,'Account owner explicitly accepting the current terms and privacy notice. Training remains optional.',
  'Read the current receipt after a timeout. A repeated consent request can issue another audit receipt.');
add('operations','care reroute report',state,rights,retryExact);
add('operations','followup',identifier,rights,retryExact);
add('operations','withdraw',state,'Owner of the identified care or report request. Safe withdrawal remains available without renewed notice.',
  'Refresh requests to confirm withdrawal. The owner can repeat withdrawal of the same record.');
add('operations','concern appeal',identifier,'Owner of the identified thread. Requires explicit action consent; safety reporting stays available despite a notice update.');
add('reviews','assign',state,'Verified safeguarding assignment or administrator with a fresh second factor. Escalated care cases only.');
add('reviews','start outcome',state,'Verified independent reviewer with a fresh second factor and a current assignment to this case.');
add('cockpit','staffQueue',either(technical,record({role:choice('safeguarding'),alerts:list(safeguardingAlert)})),'Only the requested accepted staff role with recent second factor.',safeRead);
add('cockpit','acceptInvite declineInvite',nonempty('scope',scope),'Verified invitee. Acceptance requires completed induction and fresh MFA.');
add('cockpit','invite',record({id:uuid,scope,expires:timestamp}),'Super admin with fresh MFA. Requires verification and any safeguarding checks.');
add('cockpit','returnApplication reviewLive',identifier,'Super admin. Returning an application requires fresh MFA.');
add('cockpit','incident claimIncident resolveIncident',identifier,'Super admin or active technical assignment with verified second factor.');
add('cockpit','offboard',nonempty('scope',scope),'Super admin with fresh MFA.');
add('cockpit','stop',nonempty('stopped',{const:true}),'Super admin with fresh MFA and a reviewed stop reason.');
add('cockpit','control',record({provider:text,enabled:flag}),'Super admin with fresh MFA.',
  'Read the provider state. Repeating the same change may return 409 after it is applied.');
add('cockpit','reviewResource',state,'Super admin with fresh MFA. Publication requires rights and accessible text checks.');
add('cockpit','flag resolve',state,'Active prayer report reviewer with verified second factor.');
add('cockpit','revoke',nonempty('reviewer',text),'Super admin with fresh MFA.');
add('cockpit','resolveConcern',identifier,'Safeguarding reviewer assigned to the active concern.');
add('cockpit','claimAlert promptHandover',acknowledgement,'Admin or safeguarding role. Handover requires the current claimed alert.');
add('ministry','acceptInvite declineInvite',nonempty('scope',scope),'Invited minister with verified second factor. Acceptance requires induction and fresh MFA.');
add('ministry','application',nonempty('application',nullable(record({id:uuid,name:text,ministry:text,proof:text,correction:nullable(text),submitted:timestamp}))),
  'Eligible signed-in applicant with a current notice and verified second factor.',safeRead);
add('ministry','apply cancelApplication',identifier,'Applicant acting on their own record with verified second factor. Apply requires current notice, conduct and training acknowledgements.');
add('ministry','submitResource accept close reply',state,'Verified minister with access only to the relevant own material or assigned case.');
add('ministry','escalate',acknowledgement,'Verified minister scoped to the assigned case.');
add('ministry','returnCase',identifier,'Verified minister scoped to the assigned case.');
add('billing','stripe paystack manage',nonempty('url',url),'Signed-in member. Provider and checkout availability depend on the deployment and current subscription.',
  'Refresh billing state before starting checkout after a lost response. An open compatible checkout can be reused.');
add('billing','playIntent',record({productId:text,basePlanId:text,obfuscatedAccountId:text}),'Signed-in member on a supported Play configuration.',
  'Refresh billing and Play before starting a new purchase. A pending checkout may reuse the existing reservation.');
add('billing','playVerify',record({plan:choice('free','pro'),state:text,until:nullable(timestamp),acknowledged:flag}),
  'Signed-in member presenting a valid Play receipt bound to their account.',
  'Verify the same receipt after an uncertain response. Do not start a second checkout to restore a receipt.');

add('staffMembers','suspend restore',record({id:text,banned:flag}),'Super administrator with fresh verification; protected admins cannot be targeted.');
add('today','follow unfollow save unsave voteUp voteDown clearVote',todayFeed,'Signed-in member; only delivered cards can be saved.');
add('faith','follow unfollow save unsave',faithFeed,'Signed-in members may bookmark published resources or follow active contributors.');
add('faithEditorial','grant revoke draft submit publish reject retire feature',faithEditorial,'Recent verified editorial session; publication and access changes require an administrator.');
add('todayEditorial','claim submit',todayEditorial,'Verified invitee or assigned contributor with fresh MFA.');
add('todayEditorial','invite publish retire revoke revise',todayEditorial,'Super administrator with fresh MFA and editorial review.');
add('prayerBoard','board',boardList,'Approved adult volunteer; sanitized approved intentions only.');
add('prayerBoard','decisionLoad',decisionState,'Private owner only.');
add('prayerBoard','submit revise withdraw close answered undo applyWarrior withdrawWarrior reply reviseReply finish link report decisionSave decisionDelete salvationFollowup withdrawFollowup',boardAck,'Authenticated owner or approved role, exact item permission and human moderation.');
add('prayerBoardStaff','approveWarrior revokeWarrior approveRequest returnRequest pin unpin expire approveReply returnReply declineReply resolveReport assignFollowup',boardAck,'Verified administrator; current recent factor and exact scope.');
export function actionResponse(route,name){
  const response=actions[route]?.[name];
  if(!response)throw Error('Missing response contract '+route+'/'+name);
  return response;
}
export function responseFor(route,method){
  const direct=publicResponses[route]?.[method];
  if(direct)return direct;
  if(method!=='POST'||!Object.hasOwn(actions,route))throw Error('Missing response contract '+route+'/'+method);
  const schemas=[...new Set(Object.values(actions[route]).map(({schema})=>schema))];
  return either(...schemas);
}
