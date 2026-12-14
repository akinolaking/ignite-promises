export function partnerRepository(connect) {
  return async userId => {
    const sql = await connect({userId});
    return {
      list: () => sql`SELECT owner_id = ${userId} AS owner, link_id AS "linkId",
          CASE WHEN owner_id=${userId} THEN partner_name ELSE display_name END AS name,
          ghost, notice_id AS "noticeId", acknowledged_at AS "seenAt", feeling, shared_at AS "sharedAt",
          partner_id IS NULL AS pending, expires_at AS "expiresAt"
        FROM promises_partners WHERE owner_id=${userId} OR partner_id=${userId}
        ORDER BY (owner_id=${userId}) DESC, shared_at DESC LIMIT 101`,
      blocks: () => sql`SELECT id,label,blocked_at AS "blockedAt" FROM promises_partner_blocks
          WHERE owner_id=${userId} ORDER BY blocked_at DESC`,
      invite: (name, hash) => sql`INSERT INTO promises_partners (owner_id,display_name,token_hash,expires_at)
          VALUES (${userId},${name},${hash},now()+interval '24 hours') ON CONFLICT DO NOTHING RETURNING link_id AS "linkId"`,
      accept: (hash, name) => sql`SELECT public.promises_accept_partner(${hash},${name}) AS accepted`,
      stop: (owner,id) => sql`DELETE FROM promises_partners
          WHERE ((${id}::uuid IS NULL AND owner_id=${owner}) OR link_id=${id}::uuid)
          AND (owner_id=${userId} OR partner_id=${userId}) RETURNING link_id`,
      block: id => sql`SELECT public.promises_block_partner(${id}::uuid) AS blocked`,
      unblock: id => sql`DELETE FROM promises_partner_blocks
          WHERE owner_id=${userId} AND id=${id}::uuid RETURNING id`,
      ack: id => sql`SELECT public.promises_ack_partner(${id}::uuid) AS seen`,
      ghost: (on,id) => sql`UPDATE promises_partners SET ghost=${on}, feeling=NULL, shared_at=now()
          WHERE owner_id=${userId} AND partner_id IS NOT NULL
            AND (${id}::uuid IS NULL OR link_id=${id}::uuid) RETURNING ghost`,
      share: (mood,id) => sql`UPDATE promises_partners SET feeling=${mood}, shared_at=now()
          WHERE owner_id=${userId} AND partner_id IS NOT NULL AND NOT ghost
            AND (${id}::uuid IS NULL OR link_id=${id}::uuid) RETURNING feeling`
    };
  };
}
