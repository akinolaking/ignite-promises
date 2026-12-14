async function insert(sql, owner, code, title, moodId, requestId) {
  const [created] = await sql`
    WITH expired AS (DELETE FROM promises_live_sessions WHERE expires_at <= now())
    INSERT INTO promises_live_sessions (code, owner_id, title, mood_id, request_key)
    VALUES (${code}, ${owner}, ${title}, ${moodId}, ${requestId})
    ON CONFLICT DO NOTHING RETURNING code`;
  return created;
}

async function previous(sql, owner, requestId) {
  const [previous] = await sql`
    SELECT code, title, mood_id AS "moodId" FROM promises_live_sessions
    WHERE owner_id = ${owner} AND request_key = ${requestId}`;
  return previous;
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
  return row;
}

// Each scope is bound to one authenticated host or one guest operation.
// The SQL client stays inside the repository.
export function liveRepository(connect) {
  return async context => {
    const sql = await connect(context);
    const owner = context.userId;
    return {
      async moderate({action, hashed, mayEnd, listener}) {
        // In production scopedNeon sets the context first. A local owner login
        // also needs the exact same scope when exercising this function.
        const [, [result]] = await sql.transaction([
          sql`SELECT set_config('app.room_code', ${context.roomCode}, true),
            set_config('app.user_id', ${owner || ''}, true),
            set_config('app.token_hash', ${context.tokenHash || ''}, true)
            WHERE current_user <> 'promises_runtime'`,
          sql`SELECT public.promises_live_moderate(${action}, ${hashed || null},
            ${mayEnd ?? false}, ${listener || null}::uuid) AS response`
        ]);
        return result.response;
      },
      async signal({ action, stream, listener, sdp }, limit) {
        // In production scopedNeon sets the context first. A local owner login
        // also needs the exact same scope when exercising this function.
        const [, [result]] = await sql.transaction([
          sql`SELECT set_config('app.room_code', ${context.roomCode}, true),
            set_config('app.user_id', ${owner || ''}, true),
            set_config('app.token_hash', ${context.tokenHash || ''}, true)
            WHERE current_user <> 'promises_runtime'`,
          sql`SELECT public.promises_live_signal(${action}, ${stream || null}::uuid,
            ${listener || null}::uuid, ${sdp || null}, ${limit}) AS response`
        ]);
        return result.response;
      },
      insert: (code, title, moodId, requestId) => insert(sql, owner, code, title, moodId, requestId),
      previous: requestId => previous(sql, owner, requestId),
      share: input => share(sql, input),
      close: code => closeRoom(sql, owner, code),
      summary: code => summary(sql, code, owner)
    };
  };
}
