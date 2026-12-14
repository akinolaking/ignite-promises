async function insert(sql, owner, code, title, moodId, requestId, startsAt, limit, passHash, hostLabel) {
  const [created] = await sql`
    WITH expired AS (DELETE FROM promises_live_sessions WHERE expires_at <= now())
    INSERT INTO promises_live_sessions (code, owner_id, title, mood_id, request_key, starts_at, guest_limit, original_mood, pass_hash, host_label, pass_until, expires_at)
    VALUES (${code}, ${owner}, ${title}, ${moodId}, ${requestId}, ${startsAt}, ${limit}, ${moodId}, ${passHash}, ${hostLabel},
      CASE WHEN ${passHash}::text IS NOT NULL THEN greatest(now(),${startsAt}::timestamptz)+interval '30 minutes' END,
      coalesce(${startsAt}::timestamptz,now()) + interval '3 hours')
    ON CONFLICT DO NOTHING RETURNING code`;
  return created;
}

async function previous(sql, owner, requestId) {
  const [previous] = await sql`
    SELECT code, title, CASE WHEN cue_at IS NULL THEN mood_id ELSE original_mood END AS "moodId", host_label AS "hostLabel", pass_until IS NOT NULL AS restricted, starts_at AS "startsAt" FROM promises_live_sessions
    WHERE owner_id = ${owner} AND request_key = ${requestId}`;
  return previous;
}

async function listRooms(sql, owner) {
  return sql`SELECT code, title, starts_at AS "startsAt", expires_at AS "expiresAt",
    ended_at AS "endedAt",pass_until IS NOT NULL AS restricted,seats_released AS "released",plays_released AS "played"
    FROM promises_live_sessions WHERE owner_id = ${owner} AND expires_at > now()
    ORDER BY (ended_at IS NULL) DESC, expires_at DESC LIMIT 60`;
}

async function closeRoom(sql, owner, code) {
  await sql.transaction([
    sql`UPDATE promises_live_sessions SET ended_at = COALESCE(ended_at, now())
      WHERE owner_id = ${owner} AND code = ${code}`,
    sql`DELETE FROM promises_live_themes t USING promises_live_sessions s
      WHERE s.owner_id = ${owner} AND s.code = ${code} AND t.code = s.code`
  ]);
}

async function summary(sql, code, owner, canRead) {
  // Guests receive only the public title and passage selection, response total
  // and counts above the small-group threshold. No participant list is exposed.
  const [row] = await sql`
    SELECT s.code, s.title, s.mood_id AS "moodId", s.caption, s.host_label AS "hostLabel", s.pass_until AS "passUntil", s.expires_at AS "expiresAt",
           s.relay_stream IS NOT NULL AND
             (s.relay_phone_until IS NULL OR s.relay_phone_until>clock_timestamp()) AS "relayActive",
           s.starts_at AS "startsAt", s.guest_limit AS "guestLimit", s.locked,
           coalesce(s.starts_at > now(), false) AS scheduled,
           (s.ended_at IS NOT NULL OR s.expires_at <= now()) AS ended,
           s.owner_id = ${owner} AS owns,
           agg.total, agg.counts
    FROM promises_live_sessions AS s
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(n),0)::int AS total,
             COALESCE(jsonb_object_agg(theme, n) FILTER (WHERE n >= 3), '{}'::jsonb) AS counts
      FROM (
        SELECT theme, count(*)::int AS n FROM promises_live_themes
        WHERE ${canRead}::boolean AND code = s.code AND s.ended_at IS NULL AND s.expires_at > now()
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
    // scopedNeon sets the transaction context in production. Exercise the
    // same SQL functions with the same scope for local development.
    const scope = () => sql`SELECT set_config('app.room_code', ${context.roomCode}, true),
        set_config('app.user_id', ${owner || ''}, true),
        set_config('app.token_hash', ${context.tokenHash || ''}, true)
        WHERE current_user <> 'promises_runtime'`;
    return {
      async relay(action, stream) {
        const [, [result]] = await sql.transaction([scope(),
          sql`SELECT public.promises_live_relay(${action},${stream}::uuid) AS response`
        ]);
        return result.response;
      },
      async visit({action, theme, reason, passHash, metrics}) {
        const [, [result]] = await sql.transaction([scope(),
          sql`SELECT public.promises_live_visit(${action},${theme ?? reason ?? passHash ?? metrics ?? null}) AS response`
        ]);
        return result.response;
      },
      async moderate({action, hashed, mayEnd, listener, seat}) {
        const [, [result]] = await sql.transaction([scope(),
          sql`SELECT public.promises_live_moderate(${action}, ${hashed || null},
            ${mayEnd ?? false}, ${listener || null}::uuid, ${seat || null}) AS response`
        ]);
        return result.response;
      },
      async signal({ action, stream, listener, sdp }, limit) {
        const [, [result]] = await sql.transaction([scope(),
          sql`SELECT public.promises_live_signal(${action}, ${stream || null}::uuid,
            ${listener || null}::uuid, ${sdp || null}, ${limit}) AS response`
        ]);
        return result.response;
      },
      insert: (code, input) => insert(sql, owner, code, input.title, input.moodId, input.requestId, input.startsAt, input.limit, input.passHash, input.hostLabel),
      rooms: () => listRooms(sql,owner),
      previous: requestId => previous(sql, owner, requestId),
      close: code => closeRoom(sql, owner, code),
      summary: (code, canRead) => summary(sql, code, owner, canRead)
    };
  };
}
