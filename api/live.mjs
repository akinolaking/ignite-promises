import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { moods } from '../catalogue.mjs';
import { Problem, bad, database, endpoint, readBody, session } from './_lib/server.mjs';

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

function parse(req) {
  const params = new URL(req.url, 'https://promises.invalid').searchParams;
  if (req.method === 'GET') {
    if (params.size !== 1) bad('Provide only the session code.');
    return { action: 'view', code: codeFor(params.get('code')) };
  }
  if (params.size) bad();
  const body = readBody(req, ['action', 'code', 'title', 'moodId', 'requestId', 'token', 'theme']);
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

async function createRoom(sql, owner, { title, moodId, requestId }) {
  // Reusing the same host request ID after a lost response returns the original room.
  for (let attempt = 0; attempt < 4; attempt++) {
    const [created] = await sql`
      WITH expired AS (DELETE FROM promises_live_sessions WHERE expires_at <= now())
      INSERT INTO promises_live_sessions (code, owner_id, title, mood_id, request_key)
      VALUES (${generateCode()}, ${owner}, ${title}, ${moodId}, ${requestId})
      ON CONFLICT DO NOTHING RETURNING code`;
    if (created) return created.code;
    const [previous] = await sql`
      SELECT code, title, mood_id FROM promises_live_sessions
      WHERE owner_id = ${owner} AND request_key = ${requestId}`;
    if (previous) {
      if (previous.title !== title || previous.mood_id !== moodId) {
        throw new Problem(409, 'Create a new session to change the title or verse.');
      }
      return previous.code;
    }
  }
  throw new Problem(503, 'Could not create a code. Try again.');
}

async function share(sql, { code, digest, theme }) {
  if (theme === null) {
    await sql`DELETE FROM promises_live_themes WHERE code = ${code} AND token_hash = ${digest}`;
    return;
  }
  // Lock against a concurrent host close. The host transaction waits for any
  // in-flight share to commit, then clears every response before returning.
  await sql`
    WITH active_room AS (
      SELECT code FROM promises_live_sessions
      WHERE code = ${code} AND ended_at IS NULL AND expires_at > now() FOR SHARE
    )
    INSERT INTO promises_live_themes (code, token_hash, theme)
    SELECT code, ${digest}, ${theme} FROM active_room
    ON CONFLICT (code, token_hash) DO UPDATE SET theme = EXCLUDED.theme`;
}

async function closeRoom(sql, owner, code) {
  await sql.transaction([
    sql`UPDATE promises_live_sessions SET ended_at = COALESCE(ended_at, now())
      WHERE owner_id = ${owner} AND code = ${code}`,
    sql`DELETE FROM promises_live_themes t USING promises_live_sessions s
      WHERE s.owner_id = ${owner} AND s.code = ${code} AND t.code = s.code`
  ]);
}

async function summary(sql, code, owner) {
  // Guests receive only the public title and passage selection, response total
  // and counts above the small-group threshold. No participant list is exposed.
  const [row] = await sql`
    SELECT s.code, s.title, s.mood_id AS "moodId", s.expires_at AS "expiresAt",
           (s.ended_at IS NOT NULL OR s.expires_at <= now()) AS ended,
           s.owner_id = ${owner} AS owns,
           agg.total, agg.counts
    FROM promises_live_sessions AS s
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(n),0)::int AS total,
             COALESCE(jsonb_object_agg(theme, n) FILTER (WHERE n >= 3), '{}'::jsonb) AS counts
      FROM (
        SELECT theme, count(*)::int AS n FROM promises_live_themes
        WHERE code = s.code AND s.ended_at IS NULL AND s.expires_at > now()
        GROUP BY theme
      ) AS grouped
    ) AS agg WHERE s.code = ${code}`;
  if (!row) throw new Problem(404, 'Session not found. Check the code.');
  if (owner && !row.owns) throw new Problem(403, 'Only the host can manage this session.');
  return {
    code: row.code, title: row.ended ? '' : row.title, moodId: row.ended ? null : row.moodId,
    expiresAt: new Date(row.expiresAt).toISOString(), ended: row.ended,
    total: row.ended ? 0 : row.total, counts: row.ended ? {} : row.counts,
  };
}

export function liveHandler({ connect = database, authenticate = session } = {}) {
  return endpoint(['GET', 'POST'], async req => {
    const input = parse(req);
    const guest = input.action === 'view' || input.action === 'share';
    const owner = guest ? null : (await authenticate(req)).userId;
    const sql = await connect({ userId: owner, roomCode: input.code, tokenHash: input.digest });
    const code = input.action === 'create' ? await createRoom(sql, owner, input) : input.code;
    if (input.action === 'share') await share(sql, input);
    if (input.action === 'end') await closeRoom(sql, owner, code);
    const room = await summary(sql, code, owner);
    if (input.action === 'share' && room.ended) throw new Problem(410, 'This session has ended.');
    return room;
  });
}

export default liveHandler();
