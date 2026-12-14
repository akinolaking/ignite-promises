import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
      const input = command(body, moods);
      if (input.action === 'share') return execute(input, null);
      const { userId } = await authenticate();
      if (!userId) throw new Problem(401, 'Sign in again to continue');
      return execute(input, userId);
    }
  };
}
