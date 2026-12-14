export function partnerRepository(connect) {
  return async userId => {
    const sql = await connect({userId});
    return {
      list: () => sql`SELECT owner_id = ${userId} AS owner,
          CASE WHEN owner_id=${userId} THEN partner_name ELSE display_name END AS name,
          CASE WHEN partner_id=${userId} THEN owner_id END AS id, ghost, feeling, shared_at AS "sharedAt",
          partner_id IS NULL AS pending, expires_at AS "expiresAt"
        FROM promises_partners WHERE owner_id=${userId} OR partner_id=${userId} ORDER BY shared_at DESC LIMIT 101`,
      invite: (name, hash) => sql`INSERT INTO promises_partners (owner_id,display_name,token_hash,expires_at)
          VALUES (${userId},${name},${hash},now()+interval '24 hours') ON CONFLICT DO NOTHING RETURNING expires_at`,
      accept: (hash, name) => sql`SELECT public.promises_accept_partner(${hash},${name}) AS accepted`,
      stop: owner => sql`DELETE FROM promises_partners WHERE owner_id=${owner}
          AND (owner_id=${userId} OR partner_id=${userId})`,
      ghost: on => sql`UPDATE promises_partners SET ghost=${on}, feeling=NULL, shared_at=now()
          WHERE owner_id=${userId} AND partner_id IS NOT NULL RETURNING ghost`,
      share: mood => sql`UPDATE promises_partners SET feeling=${mood}, shared_at=now()
          WHERE owner_id=${userId} AND partner_id IS NOT NULL AND NOT ghost RETURNING feeling`
    };
  };
}
