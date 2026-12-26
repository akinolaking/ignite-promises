export function partnerRepository(connect) {
  return async userId => {
    const sql = await connect({userId});
    return {
      prayerShares: async () => (await sql`SELECT item FROM public.promises_prayer_share_list() AS item`).map(r=>r.item),
      revokePrayerShare: id => sql`SELECT public.promises_revoke_prayer_share(${id}::uuid)`,
      sharePrayer: async (link,key,text) => (await sql`SELECT public.promises_share_prayer(${link}::uuid,${key},${text}) AS id`)[0]?.id,
      list: async () => (await sql`SELECT item FROM public.promises_partner_links() AS item`).map(row=>row.item),
      quiet: async () => (await sql`SELECT partner_quiet AS quiet FROM promises_profiles WHERE owner_id=${userId}`)[0]?.quiet===true,
      setQuiet: enabled => sql`SELECT public.promises_partner_quiet(${enabled}) AS updated`,
      blocks: () => sql`SELECT id,label,blocked_at AS "blockedAt" FROM promises_partner_blocks
          WHERE owner_id=${userId} ORDER BY blocked_at DESC`,
      invite: (name, hash) => sql`INSERT INTO promises_partners (owner_id,display_name,token_hash,expires_at)
          VALUES (${userId},${name},${hash},now()+interval '24 hours') ON CONFLICT DO NOTHING RETURNING link_id AS "linkId"`,
      accept: (hash, name) => sql`SELECT public.promises_accept_partner(${hash},${name}) AS accepted`,
      decline: hash => sql`SELECT public.promises_partner_decline(${hash}) AS declined`,
      stop: (owner,id) => sql`DELETE FROM promises_partners
          WHERE ((${id}::uuid IS NULL AND owner_id=${owner}) OR link_id=${id}::uuid)
          AND (owner_id=${userId} OR partner_id=${userId}) RETURNING link_id`,
      block: id => sql`SELECT public.promises_block_partner(${id}::uuid) AS blocked`,
      unblock: id => sql`DELETE FROM promises_partner_blocks
          WHERE owner_id=${userId} AND id=${id}::uuid RETURNING id`,
      ack: id => sql`SELECT public.promises_ack_partner(${id}::uuid) AS seen`,
      command: async (act,id,{proof=null,label=null,confirmedAt=null,scope=null,moment=null,at=null}={}) =>
        (await sql`SELECT public.promises_partner_command(${act},${id}::uuid,${proof},${label},${confirmedAt}::bigint,
          ${scope},${moment}::uuid,${at}::timestamptz) AS updated`)[0]?.updated===true
    };
  };
}
