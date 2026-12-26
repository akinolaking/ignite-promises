// A bounded page also keeps worst-case Unicode responses below the function limit.
const pageSize = 30;
export function journeyRepository(connect) {
  return {
    async load(userId, { first, last, before, limited }) {
      const sql = await connect({ userId });
      const [[prefs], rows, [count]] = await Promise.all([
        sql`SELECT profile FROM promises_profiles WHERE owner_id = ${userId}`,
        sql`SELECT id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision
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
    async identityProfile(userId) {
      const sql=await connect({userId});
      const [row]=await sql`SELECT profile FROM promises_profiles WHERE owner_id=${userId}`;
      return row?.profile||{};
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
    async save(userId, { day, moodId, ref, reflection, context, expectedRevision }, pro, characterCount) {
      const sql = await connect({ userId });
      const details = context ? JSON.stringify(context) : null;
      // New clients supply an opaque row revision. Existing installations can
      // still save via the old route. The owner predicate and RLS apply to every
      // check. A stale edit must never recreate an entry removed on another device.
      if (expectedRevision !== undefined) {
        const [current] = await sql`SELECT id, mood_id AS "moodId", day::text AS day, ref, reflection, context,
            created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision,
            (mood_id = ${moodId} AND ref = ${ref}
              AND (${reflection} = '' OR reflection = ${reflection})
              AND (${details}::jsonb IS NULL OR context IS NOT DISTINCT FROM ${details}::jsonb)) AS identical
          FROM promises_entries WHERE owner_id = ${userId} AND day = ${day}::date`;
        if (current?.identical) {
          // An acknowledged retry after a lost response must not mutate the row.
          const {identical,...unchanged}=current;
          return unchanged;
        }
        if ((current?.revision || 'new') !== expectedRevision) return { conflict: true };
        if (!current) {
          const [created] = await sql`INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection, context)
            VALUES (${userId}, ${day}::date, ${moodId}, ${ref}, ${reflection}, ${details}::jsonb)
            ON CONFLICT (owner_id, day) DO NOTHING
            RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context,
              created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision`;
          return created || { conflict: true };
        }
        if (!pro && reflection && characterCount(current.reflection)>140) return;
        const [updated] = await sql`UPDATE promises_entries
          SET mood_id = ${moodId}, ref = ${ref},
              reflection = COALESCE(NULLIF(${reflection}, ''), reflection),
              context = COALESCE(${details}::jsonb, CASE WHEN mood_id = ${moodId} AND ref = ${ref} THEN context END)
          WHERE owner_id = ${userId} AND day = ${day}::date
            AND encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') = ${expectedRevision}
          RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context,
            created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision`;
        return updated || { conflict: true };
      }
      if (pro || !reflection) {
        const [row] = await sql`
          INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection, context)
          VALUES (${userId}, ${day}::date, ${moodId}, ${ref}, ${reflection}, ${details}::jsonb)
          ON CONFLICT (owner_id, day) DO UPDATE
            SET mood_id = EXCLUDED.mood_id, ref = EXCLUDED.ref,
              context = COALESCE(EXCLUDED.context, CASE WHEN promises_entries.ref = EXCLUDED.ref
                AND promises_entries.mood_id = EXCLUDED.mood_id THEN promises_entries.context END),
              reflection = COALESCE(NULLIF(EXCLUDED.reflection, ''), promises_entries.reflection)
          RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision`;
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
        RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision`;
      if (row) return row;
      const [previous] = await sql`SELECT reflection FROM promises_entries
        WHERE owner_id = ${userId} AND day = ${day}::date`;
      if (!previous || characterCount(previous.reflection) > 140) return;
      const [updated] = await sql`UPDATE promises_entries
        SET mood_id = ${moodId}, ref = ${ref}, reflection = ${reflection},
            context = COALESCE(${details}::jsonb, CASE WHEN mood_id = ${moodId} AND ref = ${ref} THEN context END)
        WHERE owner_id = ${userId} AND day = ${day}::date AND reflection = ${previous.reflection}
        RETURNING id, mood_id AS "moodId", day::text AS day, ref, reflection, context, created_at AS "createdAt", encode(sha256(convert_to(jsonb_build_array(id,mood_id,ref,reflection,context)::text,'UTF8')),'hex') AS revision`;
      return updated;
    },
    async clear(userId) {
      const sql = await connect({ userId });
      await sql`DELETE FROM promises_entries WHERE owner_id = ${userId}`;
    }
  };
}

export function spiritualRepository(connect){
  return {
    async load(userId){
      const sql=await connect({userId});
      const [row]=await sql`SELECT payload AS data,revision::text AS revision FROM public.promises_spiritual_state WHERE owner_id=${userId}`;
      return row||{data:null,revision:'new'};
    },
    async save(userId,expectedRevision,data){
      const sql=await connect({userId});
      const payload=data===null?null:JSON.stringify(data);
      // Atomic compare-and-set; repeated identical delivery acknowledges the
      // prior successful write rather than replacing another device's data.
      const [same]=await sql`SELECT payload AS data,revision::text AS revision FROM public.promises_spiritual_state
        WHERE owner_id=${userId} AND payload IS NOT DISTINCT FROM ${payload}::jsonb`;
      if(same)return same;
      if(expectedRevision==='new'){
        const [created]=await sql`INSERT INTO public.promises_spiritual_state(owner_id,payload)
          VALUES(${userId},${payload}::jsonb) ON CONFLICT(owner_id) DO NOTHING RETURNING payload AS data,revision::text AS revision`;
        return created||null;
      }
      const [row]=await sql`UPDATE public.promises_spiritual_state SET payload=${payload}::jsonb,revision=gen_random_uuid()
        WHERE owner_id=${userId} AND revision=${expectedRevision}::uuid RETURNING payload AS data,revision::text AS revision`;
      return row||null;
    },
    async revoke(userId){
      const sql=await connect({userId});
      // Revoke is an explicit user action; leave a non-sensitive revision
      // marker rather than permitting an obsolete offline writer to recreate.
      const [row]=await sql`INSERT INTO public.promises_spiritual_state(owner_id,payload)
        VALUES(${userId},NULL) ON CONFLICT(owner_id) DO UPDATE SET payload=NULL,revision=gen_random_uuid()
        RETURNING payload AS data,revision::text AS revision`;
      return row;
    }
  };
}
