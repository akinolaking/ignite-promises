import { readings } from '../pairings.mjs';
import { confirmedEntry, database, endpoint, session, readBody } from './_lib/server.mjs';

export default endpoint(['POST', 'DELETE'], async req => {
  const { userId } = await session(req);
  const sql = await database({ userId });
  if (req.method === 'DELETE') {
    await sql`DELETE FROM promises_entries WHERE owner_id = ${userId}`;
    return { deleted: true };
  }
  const input = readBody(req, ['moodId', 'day', 'ref', 'reflection']);
  const { day, moodId, ref, reflection } = confirmedEntry(input, readings);
  const [entry] = await sql`
    INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection)
    VALUES (${userId}, ${day}::date, ${moodId}, ${ref}, ${reflection})
    ON CONFLICT (owner_id, day) DO UPDATE
      SET mood_id = EXCLUDED.mood_id, ref = EXCLUDED.ref,
          reflection = COALESCE(NULLIF(EXCLUDED.reflection, ''), promises_entries.reflection)
    RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, created_at AS "createdAt"`;
  return entry;
});
