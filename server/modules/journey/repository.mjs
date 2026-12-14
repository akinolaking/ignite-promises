// A bounded page also keeps worst-case Unicode responses below the function limit.
const pageSize = 30;
export function journeyRepository(connect) {
  return {
    async load(userId, { first, last, before, limited }) {
      const sql = await connect({ userId });
      const [[prefs], rows, [count]] = await Promise.all([
        sql`SELECT profile FROM promises_profiles WHERE owner_id = ${userId}`,
        sql`SELECT id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt"
            FROM promises_entries WHERE owner_id = ${userId} AND day BETWEEN ${first}::date AND ${last}::date
            AND day < COALESCE(${before}::date, 'infinity'::date) ORDER BY day DESC LIMIT ${pageSize + 1}`,
        limited ? sql`SELECT count(*)::int AS total FROM promises_entries
                      WHERE owner_id = ${userId} AND day < ${first}::date` : []
      ]);
      const history = rows.slice(0, pageSize);
      return {
        profile: prefs?.profile || {}, history,
        nextBefore: rows.length > pageSize ? history.at(-1).day : null,
        lockedCount: count?.total || 0
      };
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
    async save(userId, { day, moodId, ref, reflection, context }, pro, characterCount) {
      const sql = await connect({ userId });
      const details = context ? JSON.stringify(context) : null;
      if (pro || !reflection) {
        const [row] = await sql`
          INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection, context)
          VALUES (${userId}, ${day}::date, ${moodId}, ${ref}, ${reflection}, ${details}::jsonb)
          ON CONFLICT (owner_id, day) DO UPDATE
            SET mood_id = EXCLUDED.mood_id, ref = EXCLUDED.ref,
              context = COALESCE(EXCLUDED.context, CASE WHEN promises_entries.ref = EXCLUDED.ref
                AND promises_entries.mood_id = EXCLUDED.mood_id THEN promises_entries.context END),
                reflection = COALESCE(NULLIF(EXCLUDED.reflection, ''), promises_entries.reflection)
          RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt"`;
        return row;
      }
      // Never overwrite a long Pro reflection after downgrade. A short note
      // containing emoji can exceed 140 SQL characters, so recheck graphemes
      // and use compare-and-swap only in that uncommon case.
      const [row] = await sql`
        INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection, context)
        VALUES (${userId}, ${day}::date, ${moodId}, ${ref}, ${reflection}, ${details}::jsonb)
        ON CONFLICT (owner_id, day) DO UPDATE
          SET mood_id = EXCLUDED.mood_id, ref = EXCLUDED.ref,
              context = COALESCE(EXCLUDED.context, CASE WHEN promises_entries.ref = EXCLUDED.ref
                AND promises_entries.mood_id = EXCLUDED.mood_id THEN promises_entries.context END),
              reflection = EXCLUDED.reflection
          WHERE char_length(promises_entries.reflection) <= 140
        RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt"`;
      if (row) return row;
      const [previous] = await sql`SELECT reflection FROM promises_entries
        WHERE owner_id = ${userId} AND day = ${day}::date`;
      if (!previous || characterCount(previous.reflection) > 140) return;
      const [updated] = await sql`UPDATE promises_entries
        SET mood_id = ${moodId}, ref = ${ref}, reflection = ${reflection},
            context = COALESCE(${details}::jsonb, CASE WHEN mood_id = ${moodId} AND ref = ${ref} THEN context END)
        WHERE owner_id = ${userId} AND day = ${day}::date AND reflection = ${previous.reflection}
        RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt"`;
      return updated;
    },
    async clear(userId) {
      const sql = await connect({ userId });
      await sql`DELETE FROM promises_entries WHERE owner_id = ${userId}`;
    }
  };
}
