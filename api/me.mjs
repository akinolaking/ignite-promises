import { database, endpoint, session, readBody, preferences } from './_lib/server.mjs';

export default endpoint(['GET', 'PUT'], async req => {
  const { userId, ...access } = await session(req, req.method === 'GET');
  // Refreshing a plan never needs a copy of the user's journal.
  if (req.method === 'GET' && new URL(req.url, 'https://promises.invalid').searchParams.get('access') === '1') {
    return access;
  }
  if (req.method === 'GET' && !process.env.DATABASE_URL) {
    return { ...access, sync: false, profile: {}, history: [] };
  }
  const sql = await database({ userId });
  if (req.method === 'PUT') {
    const profile = preferences(readBody(req, ['profile']).profile);
    const [row] = await sql`
      INSERT INTO promises_profiles (owner_id, profile)
      VALUES (${userId}, ${JSON.stringify(profile)}::jsonb)
      ON CONFLICT (owner_id) DO UPDATE
        SET profile = promises_profiles.profile || EXCLUDED.profile
      RETURNING profile`;
    return row;
  }
  const [[prefs], history] = await Promise.all([
    sql`SELECT profile FROM promises_profiles WHERE owner_id = ${userId}`,
    sql`SELECT id, mood_id AS "moodId", day::text AS day, ref, reflection, created_at AS "createdAt"
        FROM promises_entries WHERE owner_id = ${userId} ORDER BY day DESC LIMIT 366`
  ]);
  return { ...access, sync: true, profile: prefs?.profile || {}, history };
});
