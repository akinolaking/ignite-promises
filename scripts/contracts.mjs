import {forAction} from './action-contracts.mjs';
import {responseFor,journalContext,profile,spiritualData} from './response-contracts.mjs';
import { writeAppleAssociation } from './apple-association.mjs';
import { versions } from '../server/shared/transport.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const routes={
  feedback:['GET POST','Member product feedback and withdrawal'],feedbackStaff:['GET POST','Administrator feedback review and consented reply'],
  prayerBoard:['GET POST','Private prayer intentions, scoped volunteer board and private decision backup'],
  prayerBoardStaff:['GET POST','Verified-administrator prayer ministry moderation and follow-up assignment'],
  notifications:['GET POST','Account-scoped in-app notification inbox and read state'],
  prayerShares:['GET POST','Member-scoped, explicitly consented prayer snapshots and revocation'],
  spiritualState:['GET POST DELETE','Optional private spiritual backup, versioned sync and cloud revocation'],
  staffMembers:['GET POST','Administrator-only member directory and account access controls'],
  staffMfa:['GET','Staff-only Clerk reverification policy and session freshness'],
  faith:['GET POST','Published and bookmarked faith resources'],
  faithEditorial:['GET POST','MFA-protected faith editorial workspace and publication'],
  today:['GET POST','Current Friday–Thursday devotional window, follows and saved journal snapshots'],
  todayEditorial:['GET POST','MFA-protected contributor workspace and editorial scheduling'],
  config:['GET','Client configuration and optional capabilities'],
  me:['GET PUT','Profile, membership, paged personal history or owner export'],
  entries:['POST DELETE','Save a reflection or clear the signed-in member’s journal'],
  live:['GET POST','Preview a room or submit a participant or host action'],
  media:['GET','Resolve an approved reading, music, chapter or separately authorised online Scripture'],
  billing:['GET POST','Membership, checkout, restore or subscription management'],
  stripeWebhook:['POST','Receive a signed Stripe event using its original bytes'],
  paystackWebhook:['POST','Receive a signed Paystack event using its original bytes'],
  partners:['GET POST','Trusted contacts, optional sharing and revocation'],
  account:['POST','Pause, restore or confirm account deletion'],
  operations:['GET POST','Terms, privacy choices, resources, prayer reports and care requests'],
  reviews:['GET POST','Independent case review with an assigned reviewer and authorised liaison'],
  cockpit:['GET POST','Staff oversight and authorisation by assigned role'],
  ministry:['GET POST','Minister assignments, follow-up and materials']
};
const text={type:'string'};
const day={type:'string',format:'date'};
const code={type:'string',pattern:'^[A-Z0-9]{6}$'};
const id={type:'string',pattern:'^[a-z0-9-]+$'};
const schemas={
  spiritualState:{expectedRevision:{type:'string',pattern:'^(new|[a-f0-9-]{36})$'},data:spiritualData},
  entries:{moodId:id,day,ref:text,reflection:{...text,maxLength:32000},context:journalContext,expectedRevision:{type:'string',pattern:'^(new|[a-f0-9]{64})$',description:'Use new for a new day or the returned entry revision when editing. On 409 retain the local draft and reload the saved entry.'}},
  me:{profile:{...profile,properties:{...profile.properties,age:{...profile.properties.age,minimum:16}},additionalProperties:false}}
};
const query={feedback:{export:{const:'1'},attachment:{type:'string',format:'uuid'},offset:{type:'integer'}},feedbackStaff:{category:text,build:text,screen:text,status:text,offset:{type:'integer'}},notifications:{board:{const:'1'},before:{type:'string',pattern:'^[a-f0-9]{64}$'}},staffMembers:{offset:{type:'integer',minimum:0},search:{type:'string',maxLength:100}},faith:{scope:{const:'public'}},today:{scope:{enum:['public','votes']},after:{type:'string',format:'uuid'}},live:{code:{...code,pattern:'^[A-Za-z0-9]{6}$'}},me:{before:day,access:{enum:['1']},export:{enum:['1']}},media:{id,chapter:{enum:['WEB']},edition:{enum:['NKJV']},access:{enum:['1']},entitlement:{enum:['1']},passage:{type:'string',pattern:'^[A-Z0-9]{3}\\.[1-9]\\d{0,2}(?:\\.[1-9]\\d{0,2}(?:-[1-9]\\d{0,2})?)?$'}}};
export function contract(){
  const paths={};
  for(const [path,name] of Object.entries(versions)){
    const [methods,summary]=routes[name];
    const item=paths['/v1/'+path]={};
    for(const method of methods.split(' ')){
      const hook=name.endsWith('Webhook');
      const optional=['media','live'].includes(name)||['today','faith'].includes(name)&&method==='GET';
      const security=hook?[{[name]:[]}]:name==='config'?[]:[...(optional?[{}]:[]),{member:[]}];
      const op=item[method.toLowerCase()]={operationId:name+'_'+method.toLowerCase(),summary,security,
        responses:{
          200:{description:'Request accepted',content:{'application/json':{schema:responseFor(name,method)}}},
          default:{description:'Rejected or temporarily unavailable',content:{'application/json':{schema:{
            type:'object',required:['error'],properties:{error:text,code:text}
          }}}}
        }};
      op.tags=[name];
      if(name==='reviews'&&method==='GET')op.parameters=[{in:'query',name:'scope',required:false,
        schema:{const:'staff'},description:'Only safeguarding and administrator accounts can read the staff queue. Omit for personal assignments.'}];
      op['x-promises-legacy-path']='/api/'+name;
      op.responses[200].headers={'X-Request-Id':{description:'Request reference in hosted environments',schema:text},
        'Cache-Control':{schema:{const:'private, no-store'}}};
      op['x-promises-retry']=method==='GET'?'Read again after a transient failure. Honour Retry-After when supplied.':
        method==='DELETE'?'Confirm deletion explicitly. After a timeout, refresh before considering a repeat. A new save may have occurred.':
        name==='entries'?'Retain the draft and retry an identical versioned save after a lost response. On entry_changed reload and review before retrying.':
        name==='me'?'Read the current preferences after an uncertain response. Sending the same merge can overwrite another device’s newer edit.':
        'Use the retry rule on the selected request alternative.';
      for(const [status,description] of Object.entries({400:'Check the submitted fields',401:'Sign in again',403:'This action requires permission or consent',405:'Method not allowed',414:'URL too long',404:'Unavailable record',409:'State changed. Preserve the draft and reload.',410:'Expired or ended',413:'Body too large',415:'Expected JSON',429:'Rate limit reached',503:'Try again later'})){
        op.responses[status]={...op.responses.default,description};
      }
      op.responses[429].headers={'Retry-After':{description:'Seconds until a transport rate bucket resets, when available',schema:{type:'integer',minimum:1}}};
      if(name==='media')op.description='Theme resolution is public. Chapter, edition access, metadata-only staging entitlement and licensed online passages require an authenticated account; no permanent offline or sharing rights granted.';
      if(name==='billing')op.description='Use the server-defined plan. A checkout redirect does not grant access. Refresh account status after the verified provider callback.';
      if(hook){
        op.description='Verify the signature on the original request bytes. Provider event IDs deduplicate redelivery.';
        op['x-promises-retry']='The provider can redeliver the same signed event. Keep the original bytes and event identity.';
      }
      if(name==='media')op.description='Public catalogue fields require a known catalogue ID. chapter=WEB requires a signed-in Pro account.';
      if(name==='me'&&method==='GET')op.description='Use access=1 alone for entitlements. For an owner export use export=1 and optionally before. Preserve returned nextBefore for pagination.';
      if(method==='GET' && query[name])op.parameters=Object.entries(query[name]).map(([key,schema])=>({
        name:key,in:'query',required:['code','id'].includes(key),schema
      }));
      if(name==='me'||name==='entries')(op.parameters??=[]).push({name:'X-Time-Zone',in:'header',description:'IANA time zone for the member’s calendar days',schema:text});
      if(['POST','PUT'].includes(method)){
        const shape=schemas[name];
        const required={spiritualState:['expectedRevision','data'],entries:['moodId','day','ref'],me:['profile']};
        const schema=name==='feedback'?{oneOf:[{type:'object',additionalProperties:false,required:['action','requestKey','category','message','replyAllowed'],properties:{action:{const:'submit'},requestKey:text,category:{enum:['improvement','issue','general']},message:{type:'string',maxLength:1500},replyAllowed:{type:'boolean'},build:{type:['string','null']},platform:{type:['string','null']},screen:{type:['string','null']},screenshot:{type:['string','null'],maxLength:90000},screenshotType:{type:['string','null']}}},{type:'object',additionalProperties:false,required:['action','id'],properties:{action:{const:'withdraw'},id:{type:'string',format:'uuid'}}}]}:name==='feedbackStaff'?{oneOf:[{type:'object',additionalProperties:false,required:['action','id'],properties:{action:{const:'triage'},id:{type:'string',format:'uuid'},status:{enum:['new','acknowledged','planned','resolved','closed']},priority:{enum:['low','normal','high']},assign:{enum:['me','none']},reply:{type:'string',maxLength:1000},incidentId:{type:['string','null'],format:'uuid'}}},{type:'object',additionalProperties:false,required:['action'],properties:{action:{const:'purgeExpired'}}}]}:name==='notifications'?{oneOf:['read','unread','readAll'].map(action=>({type:'object',additionalProperties:false,properties:{action:{const:action},...(action==='readAll'?{}:{id:{type:'string',pattern:'^[a-f0-9]{64}$'}})},required:action==='readAll'?['action']:['action','id']}))}:name==='me'&&method==='PUT'?{type:'object',properties:{...schemas.me,repairName:{const:true}},additionalProperties:false,oneOf:[{required:['profile'],not:{required:['repairName']}},{required:['repairName'],not:{required:['profile']}}]}:hook?{type:'object',description:'Provider event. Preserve the original request bytes for signature verification.'}:
          forAction(name)??{type:'object',properties:shape,required:required[name],additionalProperties:false};
        op.requestBody={required:true,content:{'application/json':{schema}}};
      }
    }
  }
  return {openapi:'3.1.0',info:{title:'Promises',version:'1.2.0',description:'Use Clerk bearer tokens for account actions. Guest Live participants use room capabilities. Provider callbacks and checkout are unavailable on the public testing backend.'},
    servers:[{url:'/'}],paths,components:{securitySchemes:{
      member:{type:'http',scheme:'bearer',bearerFormat:'JWT'},
      stripeWebhook:{type:'apiKey',in:'header',name:'Stripe-Signature'},
      paystackWebhook:{type:'apiKey',in:'header',name:'x-paystack-signature'}
    }}};
}
// Expo signs direct APKs with the managed upload certificate. Play re-signs store packages.
const directCert='0A:FD:52:02:92:85:62:AA:A9:D5:CE:50:ED:E6:A1:D1:F9:C0:53:3E:02:A5:DC:C5:57:25:98:E6:58:89:FA:23';
// Direct downloads moved between Expo signers. Support both installed populations.
const promisesAppCert='1D:48:D1:50:F2:AD:43:FD:DF:22:07:B4:E0:14:0B:DF:72:5B:45:B8:A9:B2:92:AB:36:5D:BE:C5:2D:B7:53:F3';
export function links(env) {
  const test=env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b' &&
    env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app';
  const direct=env.VERCEL_ENV==='production' && env.VERCEL_PROJECT_ID==='prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk'
    && env.PROMISES_INTERNAL_APK_LINKS==='true';
  const fingerprint=test||direct?directCert:env.VERCEL_ENV==='production'?env.ANDROID_APP_LINK_SHA256:'';
  if(!fingerprint)return [];
  if(!/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint)||(!test&&!direct&&fingerprint===directCert))throw Error('Verify Android signing certificate');
  return [{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:'com.onenetservers.ignitepromises',sha256_cert_fingerprints:direct?[fingerprint,promisesAppCert]:[fingerprint]}}];
}
export async function publishContracts(root,out,env=process.env){
  const schema=contract();
  const config=JSON.parse(await readFile(join(root,'vercel.json'),'utf8'));
  for(const [path,name] of Object.entries(versions)){
    if(config.rewrites.filter(r=>r.source==='/v1/'+path&&r.destination==='/api?__action='+name).length!==1)throw Error('Missing rewrite for '+path);
  }
  await mkdir(join(out,'.well-known'),{recursive:true});
  await writeFile(join(out,'.well-known','assetlinks.json'),JSON.stringify(links(env)));
  await writeAppleAssociation(out,env);
  await writeFile(join(out,'openapi.json'),JSON.stringify(schema));
}
