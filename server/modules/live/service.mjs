import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Problem, bad } from '../../shared/errors.mjs';

const themes = new Set(['peace', 'hope', 'comfort', 'strength', 'gratitude', 'guidance']);
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generateCode = () => Array.from(randomBytes(6), byte => alphabet[byte & 31]).join('');

function codeFor(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9]{6}$/.test(value)) bad('Enter the six-character session code.');
  return value.toUpperCase();
}

function keyFor(raw) {
  if (typeof raw !== 'string' || !/^(?:[a-f\d]{32,128}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(raw)) {
    bad('Invalid session key.');
  }
  return raw.toLowerCase().replaceAll('-', '');
}

const guestActions = new Set(['share','join','depart','report','quality','cancelAudioWait']);
const guestDigest = (code, token) => createHash('sha256').update(code + '/' + keyFor(token)).digest('hex');

function passDigest(value) {
  if (typeof value!=='string'||!/^[a-f0-9]{12}$/i.test(value)) bad('Enter the 12-character access pass.');
  return createHash('sha256').update('live-pass/'+value.toLowerCase()).digest('hex');
}
function cleanLabel(value, max) {
  if (value===null||value===undefined)return null;
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\p{Cc}\p{Cf}<>]/u.test(value))bad('Use plain text.');
  return value.trim();
}
function quality(metrics) {
  const fields=['delay','stalls','stalled','heard','loss','reconnects'];
  if(!metrics || typeof metrics!=='object' || Array.isArray(metrics) ||
    Object.keys(metrics).length!==fields.length ||
    fields.some(k=>!Number.isSafeInteger(metrics[k])||metrics[k]<0||metrics[k]>10_800_000))bad();
  return JSON.stringify(metrics);
}

function command(body, permittedPassage) {
  const only = (...keys) => {
    if (Object.keys(body).some(key => key !== 'action' && !keys.includes(key))) bad();
  };
  const { action } = body;
  if (action === 'create') {
    only('title', 'moodId', 'requestId', 'startsAt','pass','hostLabel');
    const passHash=body.pass===undefined?null:passDigest(body.pass);
    const hostLabel=cleanLabel(body.hostLabel,48);
    const startsAt = body.startsAt ?? null;
    if (startsAt !== null && (typeof startsAt !== 'string' || !Number.isFinite(Date.parse(startsAt)) ||
      new Date(startsAt).toISOString() !== startsAt || Date.parse(startsAt) < Date.now()-60000 ||
      Date.parse(startsAt) > Date.now()+90*86400000)) bad('Choose a time within the next 90 days.');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 80 || /[\p{Cc}\p{Cf}<>]/u.test(title)) bad('Enter a short session title.');
    const moodId = body.moodId ?? null;
    if (moodId !== null && !permittedPassage(moodId)) bad('Choose a known theme.');
    return { action, title, moodId, startsAt, passHash, hostLabel, requestId: keyFor(body.requestId ?? randomUUID()) };
  }
  const code = codeFor(body.code);
  if (guestActions.has(action)) {
    const digest = guestDigest(code,body.token);
    if(action==='join'){
      only('code','token','pass');
      return {action,code,digest,passHash:body.pass===undefined?null:passDigest(body.pass)};
    }
    if(action==='quality'){
      only('code','token','metrics');
      return {action,code,digest,metrics:quality(body.metrics)};
    }
    if (action === 'share') {
      only('code', 'token', 'theme');
      if (body.theme !== null && !themes.has(body.theme)) bad('Choose a theme or withdraw your response.');
      return { action, code, digest, theme: body.theme };
    }
    if (action === 'report') {
      only('code', 'token', 'reason');
      if (!['content','safety','sound'].includes(body.reason)) bad('Choose a reason to report.');
      return { action, code, digest, reason: body.reason };
    }
    only('code', 'token');
    return { action, code, digest };
  }
  if (action !== 'end' && action !== 'resume') bad();
  only('code');
  return { action, code };
}

async function createRoom(store, input) {
  const { title, moodId, requestId, startsAt } = input;
  // A host retry after a lost response returns the original room.
  for (let attempt = 0; attempt < 4; attempt++) {
    const created = await store.insert(generateCode(), input);
    if (created) return created.code;
    const previous = await store.previous(requestId);
    if (previous) {
      if (previous.title !== title || previous.moodId !== moodId || !!input.passHash!==!!previous.restricted ||
          (previous.hostLabel??null)!==input.hostLabel ||
          (previous.startsAt ? new Date(previous.startsAt).toISOString() : null) !== startsAt) {
        throw new Problem(409, 'Create a new session to change the title or verse.');
      }
      return previous.code;
    }
  }
  throw new Problem(503, 'Could not create a code. Try again.');
}

function summary(row, owner, grant,gatheringPassage) {
  if (!row) throw new Problem(404, 'Session not found. Check the code.');
  if (owner && !row.owns) throw new Problem(403, 'Only the host can manage this session.');
  const visible = !row.ended && (owner || grant?.admitted);
  const passage=visible&&gatheringPassage(row.moodId);
  return {
    code: row.code, title: row.ended ? '' : row.passUntil && !visible?'Private gathering':row.title, moodId: visible ? row.moodId : null,
    ...(passage?{passage}:{}),
    ...(!row.ended ? {
      admissionRequired:true, scheduled:!!row.scheduled,
      ...(row.passUntil?{restricted:true,...(owner?{passUntil:new Date(row.passUntil).toISOString()}:{}),
        ...(grant?.needsPass?{needsPass:true}:grant?.pendingApproval?{pendingApproval:true,visitor:grant.visitor}:{})}:{}),
      ...(visible&&row.caption?{caption:row.caption}:{}),
      ...(visible&&row.hostLabel?{hostLabel:row.hostLabel}:{}),
      startsAt:row.startsAt ? new Date(row.startsAt).toISOString() : null,
      ...(owner ? {guestLimit:row.guestLimit, locked:row.locked} : grant?.admitted
        ? {admitted:true,...(grant.visitor?{visitor:grant.visitor}:{})}
        : grant?.waiting ? {waiting:true,position:grant.position} : grant?.locked ? {locked:true} : {})
    } : {}),
    expiresAt: new Date(row.expiresAt).toISOString(), ended: row.ended,
    total: visible ? row.total : 0, counts: visible ? row.counts : {},
  };
}

const moderation = new Set(['approveGuest','rotatePass','cue','delegate', 'revokeRole', 'acceptRole', 'roleInfo', 'removeListener', 'removeGuest', 'lock', 'unlock', 'haltAudio', 'delegateEnd']);
async function manage(body, authenticate, repository,permittedPassage,gatheringPassage) {
  const action=body.action, code=codeFor(body.code);
  const fields=new Set(['action','code']);
  if (action==='delegate' || action==='acceptRole') fields.add('token');
  if (action==='removeListener' || action==='removeGuest') fields.add('listener');
  if (!['delegate','revokeRole','lock','unlock','rotatePass','approveGuest'].includes(action)) fields.add('seat');
  if (action==='approveGuest'||action==='delegate') fields.add('listener');
  if (action==='rotatePass')fields.add('pass');
  if(action==='cue'){fields.add('moodId');fields.add('caption');}
  let seat=body.seat===undefined ? null : guestDigest(code,body.seat);
  if (action==='delegate'){
    fields.add('mayEnd');fields.add('mayCue');
    if(body.mayCue!==undefined&&typeof body.mayCue!=='boolean')bad();
    if(body.mayCue===true)seat='cue';
  }
  if (Object.keys(body).some(key=>!fields.has(key))) bad();
  if (action==='delegate' && typeof body.mayEnd!=='boolean') bad();
  let hashed=fields.has('token') ? createHash('sha256').update('delegate/'+code+'/'+keyFor(body.token)).digest('hex') : null;
  if(action==='rotatePass')hashed=passDigest(body.pass);
  if(action==='cue'){
    if(body.moodId!==null&&!permittedPassage(body.moodId))bad('Choose a known theme.');
    hashed=JSON.stringify({moodId:body.moodId,caption:cleanLabel(body.caption,240)});
  }
  const listener=fields.has('listener') && (action!=='delegate'||body.listener!==undefined) ? uuid(body.listener) : null;
  const {userId}=await authenticate();
  if (!userId) throw new Problem(401,'Sign in to moderate.');
  const store=await repository({userId, roomCode:code});
  const result=await store.moderate({action,hashed,mayEnd:body.mayEnd,listener,seat});
  if (result.error==='ended') throw new Problem(410,'This session has ended.');
  if (result.error) throw new Problem(403,'Access denied or invitation expired.');
  return action==='cue'&&gatheringPassage(body.moodId)?{...result,passage:gatheringPassage(body.moodId)}:result;
}

const broadcasterActions = new Set(['broadcast', 'audience', 'stopAudio', 'offer']);
const listenerActions = new Set(['listen', 'answer', 'leaveAudio', 'connected']);
const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const uuid = value => {
  if (typeof value !== 'string' || !uuidPattern.test(value)) bad('Invalid broadcast key.');
  return value.toLowerCase();
};

function description(value, direction, relayOnly) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 16384 ||
    !/^v=0\r?\n/.test(value) || /[^\x20-\x7e\r\n]/.test(value)) bad('Invalid audio connection.');
  const rows = value.split(/\r?\n/);
  const [media, other] = rows.filter(row => row.startsWith('m='));
  const directions = rows.filter(row => /^a=(sendonly|recvonly|sendrecv|inactive)$/.test(row));
  if (!media?.startsWith('m=audio ') || other || directions.length !== 1 ||
      directions[0] !== 'a=' + direction || !rows.some(row => row.startsWith('a=fingerprint:')) ||
      !rows.some(row => row.startsWith('a=ice-ufrag:')) ||
      (relayOnly && rows.some(row => row.startsWith('a=candidate:') && !row.includes(' typ relay')))) {
    bad('Expected a one-way audio connection.');
  }
  return value;
}

// coturn REST credentials are temporary and restricted to this session's
// lifetime. Without a relay, use host network candidates only, no external STUN.
function turn() {
  const url = process.env.LIVE_TURN_URL, secret = process.env.LIVE_TURN_SECRET;
  if (!url && !secret) return null;
  if (!/^turns?:[\w.-]+(?::\d{1,5})?(?:\?transport=(?:tcp|udp))?$/.test(url) || !secret) {
    throw new Problem(503, 'The audio relay is unavailable.');
  }
  return { url, secret };
}
function rtcConfig(relay) {
  if (!relay) return { iceServers: [] };
  const username = Math.floor(Date.now() / 1000 + 3 * 3600) + ':' + randomUUID();
  const credential = createHmac('sha1', relay.secret).update(username).digest('base64');
  return { iceTransportPolicy: 'relay', iceServers: [{ urls: relay.url, username, credential }] };
}
const problems = {
  busy: [409, 'Another device is broadcasting. Stop it first.'],
  ended: [410, 'This session has ended.'],
  expired: [410, 'The connection expired. Join again.'],
  forbidden: [403, 'Only the host can broadcast here.'],
  full: [409, 'All audio places are taken. Try again shortly.'],
  offline: [409, 'The host has not started audio yet.']
};

async function audioSignal(body, authenticate, repository) {
  const { action } = body;
  const host = broadcasterActions.has(action);
  const start = action === 'listen' && body.listener === undefined;
  const peer = !start && (!host || action === 'offer');
  const exchange = action === 'offer' || action === 'answer';
  const fields = new Set(['action', 'code']);
  if (!host) fields.add('token');
  if (!start) fields.add('stream');
  if(start)fields.add('queue');
  if(start && body.queue!==undefined&&body.queue!==true)bad();
  if (peer) fields.add('listener');
  if (exchange) fields.add('sdp');
  if (Object.keys(body).some(key => !fields.has(key))) bad();
  const code = codeFor(body.code);
  const digest = host ? undefined : guestDigest(code,body.token);
  const stream = start ? undefined : uuid(body.stream);
  const listener = peer ? uuid(body.listener) : undefined;
  const relay = (exchange || action === 'broadcast' || start) && turn();
  const sdp = exchange ? description(body.sdp, host ? 'sendonly' : 'recvonly', relay) : undefined;
  const principal = host ? await authenticate() : null;
  if (host && !principal?.userId) throw new Problem(401, 'Sign in again to continue.');
  const store = await repository({ userId: principal?.userId || null, roomCode: code, tokenHash: digest });
  const limit = action === 'broadcast' ? (principal.adFree === true ? 12 : 5) : start&&body.queue?1:null;
  const result = await store.signal({ action, stream, listener, sdp }, limit);
  if (Object.hasOwn(problems, result.error)) {
    throw new Problem(...problems[result.error], 'audio_' + result.error);
  }
  if ((start && !result.audioWaiting) || action === 'broadcast') result.rtc = rtcConfig(relay);
  return result;
}

export function liveService({ repository, moods, relay, gatheringPassage=()=>null,gatheringsV2=false }) {
  const permittedPassage=id=>moods.some(m=>m.id===id)||(gatheringsV2&&!!gatheringPassage(id));
  async function external(body, authenticate) {
    const {action}=body;
    const code=codeFor(body.code);
    const probe=action==='relayProbe';
    const open=action==='openRelay';
    const phone=open&&body.mode==='phone';
    const renew=action==='renewRelay';
    const fields=['action','code',...(probe?['stream','token']:open?['licensed','mode']:renew?['stream','licensed']:['stream'])];
    if (Object.keys(body).some(k=>!fields.includes(k)) ||
        (open && (body.licensed!==true || Object.hasOwn(body,'mode')&&!phone))||renew&&(body.licensed!==true||!body.stream)) bad();
    if (!relay && action!=='closeRelay') throw new Problem(503, 'The device relay is unavailable.');
    if(renew&&!relay?.renewPhone)throw new Problem(403,'Relay renewal unavailable.');
    if(phone&&!relay.phonePublisher)throw new Problem(503,'The phone microphone relay is unavailable.');
    const stream=open?randomUUID():probe||Object.hasOwn(body,'stream')?uuid(body.stream):null;
    let userId=null;
    if (probe) {
      if (!relay.probe(code,stream,body.token)) throw new Problem(403,'Access denied.');
    } else {
      const principal=await authenticate();
      userId=principal?.userId;
      if(!userId)throw new Problem(401,'Sign in to manage a broadcast.');
      if((open||renew) && principal.adFree!==true)throw new Problem(403,'A Pro subscription is required.');
    }
    const store=await repository({roomCode:code,userId});
    const result=await store.relay(phone?'openPhoneRelay':renew?'renewPhoneRelay':action,stream);
    if(result.error==='ended')throw new Problem(410,'The room is unavailable.');
    if(result.error==='busy')throw new Problem(409,'This session is already broadcasting.','relay_busy');
    if(result.error)throw new Problem(403,'Access denied.');
    return renew?relay.phonePublisher(code,stream):open?(phone?relay.phonePublisher:relay.publisher)(code,stream):result;
  }

  async function execute(input, owner) {
    const store = await repository({ userId: owner, roomCode: input.code, tokenHash: input.digest });
    const code = input.action === 'create' ? await createRoom(store, input) : input.code;
    let grant;
    if (guestActions.has(input.action)) {
      grant = await store.visit(input);
      if (grant.error==='ended') throw new Problem(410, 'This session has ended.');
      if (grant.error==='missing') throw new Problem(404, 'Session not found. Check the code.');
      if (grant.error) throw new Problem(403, 'This room is unavailable.');
      if (grant.departed || grant.reported || grant.recorded) return {code, ok:true};
      if (input.action !== 'join' && !grant.admitted) throw new Problem(409,'Join the session before sharing.');
    }
    if (input.action === 'end') await store.close(code);
    const row=await store.summary(code, !!owner || !!grant?.admitted);
    const stream=grant?.relay;
    if(grant)delete grant.relay;
    const room = summary(row, owner, grant,gatheringPassage);
    if (!room.ended && owner && (relay || row.relayActive)) {
      room.relayAvailable=!!relay && row.guestLimit===null;
      room.phoneRelayAvailable=!!relay?.phonePublisher && row.guestLimit===null;
      room.relayActive=!!row.relayActive;
    }
    if(!room.ended && grant?.admitted && stream && row.relayActive && relay) {
      room.playback=relay.listener(code,stream,grant.visitor);
      if(relay.renewPhone)room.relayResume=true;
    }
    if (input.action === 'share' && room.ended) throw new Problem(410, 'This session has ended.');
    return room;
  }

  return {
    view(code) {
      return execute({ action: 'view', code: codeFor(code) }, null);
    },
    async change(body, authenticate) {
      if (['openRelay','closeRelay','relayProbe','renewRelay'].includes(body.action)) return external(body,authenticate);
      if (moderation.has(body.action)) return manage(body, authenticate, repository,permittedPassage,gatheringPassage);
      if (broadcasterActions.has(body.action) || listenerActions.has(body.action)) {
        return audioSignal(body, authenticate, repository);
      }
      if(body.action==='rooms'){
        if(Object.keys(body).length!==1)bad();
        const {userId}=await authenticate();
        if(!userId)throw new Problem(401,'Sign in to manage your sessions.');
        const store=await repository({userId});
        return {rooms:await store.rooms()};
      }
      const input = command(body, permittedPassage);
      if (guestActions.has(input.action)) return execute(input, null);
      const { userId, adFree } = await authenticate();
      if (input.action==='create') input.limit = adFree === true ? null : 5;
      if (!userId) throw new Problem(401, 'Sign in again to continue');
      return execute(input, userId);
    }
  };
}
