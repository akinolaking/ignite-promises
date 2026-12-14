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

function command(body, moods) {
  const only = (...keys) => {
    if (Object.keys(body).some(key => key !== 'action' && !keys.includes(key))) bad();
  };
  const { action } = body;
  if (action === 'create') {
    only('title', 'moodId', 'requestId');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 80 || /[\p{Cc}\p{Cf}<>]/u.test(title)) bad('Enter a short session title.');
    const moodId = body.moodId ?? null;
    if (moodId !== null && !moods.some(m => m.id === moodId)) bad('Choose a known theme.');
    return { action, title, moodId, requestId: keyFor(body.requestId ?? randomUUID()) };
  }
  const code = codeFor(body.code);
  if (action === 'share') {
    only('code', 'token', 'theme');
    if (body.theme !== null && !themes.has(body.theme)) bad('Choose a theme or withdraw your response.');
    const digest = createHash('sha256').update(code + '/' + keyFor(body.token)).digest('hex');
    return { action, code, digest, theme: body.theme };
  }
  if (action !== 'end' && action !== 'resume') bad();
  only('code');
  return { action, code };
}

async function createRoom(store, { title, moodId, requestId }) {
  // A host retry after a lost response returns the original room.
  for (let attempt = 0; attempt < 4; attempt++) {
    const created = await store.insert(generateCode(), title, moodId, requestId);
    if (created) return created.code;
    const previous = await store.previous(requestId);
    if (previous) {
      if (previous.title !== title || previous.moodId !== moodId) {
        throw new Problem(409, 'Create a new session to change the title or verse.');
      }
      return previous.code;
    }
  }
  throw new Problem(503, 'Could not create a code. Try again.');
}

function summary(row, owner) {
  if (!row) throw new Problem(404, 'Session not found. Check the code.');
  if (owner && !row.owns) throw new Problem(403, 'Only the host can manage this session.');
  return {
    code: row.code, title: row.ended ? '' : row.title, moodId: row.ended ? null : row.moodId,
    expiresAt: new Date(row.expiresAt).toISOString(), ended: row.ended,
    total: row.ended ? 0 : row.total, counts: row.ended ? {} : row.counts,
  };
}

const moderation = new Set(['delegate', 'revokeRole', 'acceptRole', 'roleInfo', 'removeListener', 'haltAudio', 'delegateEnd']);
async function manage(body, authenticate, repository) {
  const action=body.action, code=codeFor(body.code);
  const fields=new Set(['action','code']);
  if (action==='delegate' || action==='acceptRole') fields.add('token');
  if (action==='removeListener') fields.add('listener');
  if (action==='delegate') fields.add('mayEnd');
  if (Object.keys(body).some(key=>!fields.has(key))) bad();
  if (action==='delegate' && typeof body.mayEnd!=='boolean') bad();
  const hashed=fields.has('token') ? createHash('sha256').update('delegate/'+code+'/'+keyFor(body.token)).digest('hex') : null;
  const listener=fields.has('listener') ? uuid(body.listener) : null;
  const {userId}=await authenticate();
  if (!userId) throw new Problem(401,'Sign in to moderate.');
  const store=await repository({userId, roomCode:code});
  const result=await store.moderate({action,hashed,mayEnd:body.mayEnd,listener});
  if (result.error==='ended') throw new Problem(410,'This session has ended.');
  if (result.error) throw new Problem(403,'Access denied or invitation expired.');
  return result;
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
  if (peer) fields.add('listener');
  if (exchange) fields.add('sdp');
  if (Object.keys(body).some(key => !fields.has(key))) bad();
  const code = codeFor(body.code);
  const digest = host ? undefined : createHash('sha256').update('audio/' + code + '/' + keyFor(body.token)).digest('hex');
  const stream = start ? undefined : uuid(body.stream);
  const listener = peer ? uuid(body.listener) : undefined;
  const relay = (exchange || action === 'broadcast' || start) && turn();
  const sdp = exchange ? description(body.sdp, host ? 'sendonly' : 'recvonly', relay) : undefined;
  const principal = host ? await authenticate() : null;
  if (host && !principal?.userId) throw new Problem(401, 'Sign in again to continue.');
  const store = await repository({ userId: principal?.userId || null, roomCode: code, tokenHash: digest });
  const limit = action === 'broadcast' ? (principal.adFree === true ? 12 : 5) : null;
  const result = await store.signal({ action, stream, listener, sdp }, limit);
  if (Object.hasOwn(problems, result.error)) {
    throw new Problem(...problems[result.error], 'audio_' + result.error);
  }
  if (start || action === 'broadcast') result.rtc = rtcConfig(relay);
  return result;
}

export function liveService({ repository, moods }) {
  async function execute(input, owner) {
    const store = await repository({ userId: owner, roomCode: input.code, tokenHash: input.digest });
    const code = input.action === 'create' ? await createRoom(store, input) : input.code;
    if (input.action === 'share') await store.share(input);
    if (input.action === 'end') await store.close(code);
    const room = summary(await store.summary(code), owner);
    if (input.action === 'share' && room.ended) throw new Problem(410, 'This session has ended.');
    return room;
  }

  return {
    view(code) {
      return execute({ action: 'view', code: codeFor(code) }, null);
    },
    async change(body, authenticate) {
      if (moderation.has(body.action)) return manage(body, authenticate, repository);
      if (broadcasterActions.has(body.action) || listenerActions.has(body.action)) {
        return audioSignal(body, authenticate, repository);
      }
      const input = command(body, moods);
      if (input.action === 'share') return execute(input, null);
      const { userId } = await authenticate();
      if (!userId) throw new Problem(401, 'Sign in again to continue');
      return execute(input, userId);
    }
  };
}
