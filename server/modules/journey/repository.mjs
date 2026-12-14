export function journeyRepository(connect) {
  return {
    async load(userId) {
      const sql = await connect({ userId });
      const [[prefs], history] = await Promise.all([
        sql`SELECT profile FROM promises_profiles WHERE owner_id = ${userId}`,
        sql`SELECT id, mood_id AS "moodId", day::text AS day, ref, reflection, created_at AS "createdAt"
            FROM promises_entries WHERE owner_id = ${userId} ORDER BY day DESC LIMIT 366`
      ]);
      return { profile: prefs?.profile || {}, history };
    },
    async update(userId, profile) {
      const sql = await connect({ userId });
      const [row] = await sql`
        INSERT INTO promises_profiles (owner_id, profile)
        VALUES (${userId}, ${JSON.stringify(profile)}::jsonb)
        ON CONFLICT (owner_id) DO UPDATE
          SET profile = promises_profiles.profile || EXCLUDED.profile
        RETURNING profile`;
      return row;
    },
    async save(userId, { day, moodId, ref, reflection }) {
      const sql = await connect({ userId });
      const [entry] = await sql`
        INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection)
        VALUES (${userId}, ${day}::date, ${moodId}, ${ref}, ${reflection})
        ON CONFLICT (owner_id, day) DO UPDATE
          SET mood_id = EXCLUDED.mood_id, ref = EXCLUDED.ref,
              reflection = COALESCE(NULLIF(EXCLUDED.reflection, ''), promises_entries.reflection)
        RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, created_at AS "createdAt"`;
      return entry;
    },
    async clear(userId) {
      const sql = await connect({ userId });
      await sql`DELETE FROM promises_entries WHERE owner_id = ${userId}`;
    }
  };
}
