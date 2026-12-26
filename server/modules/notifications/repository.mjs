// Deliberately derive metadata from real source events; no private notes,
// prayer text, feeling names, recipient IDs, arbitrary URLs or push tokens.
export function notificationRepository(connect,boardEnabled=false){
  return {
    async list(owner) {
      const sql=await connect({userId:owner});
      const ops=sql`SELECT set_config('app.ops_role','member',true)`;
      const query=sql`
        WITH partner_links AS MATERIALIZED (
          SELECT item FROM public.promises_partner_links() AS link(item)
          WHERE item->>'moment' IS NOT NULL AND item->>'sharedAt' IS NOT NULL
        ), events AS (
          SELECT encode(sha256(convert_to('checkin:'||id::text,'UTF8')),'hex') AS id,
            'checkin' AS kind, created_at AS at
          FROM public.promises_entries WHERE owner_id=${owner} AND created_at>now()-interval '90 days'
          UNION ALL
          SELECT encode(sha256(convert_to('care:'||id::text||':'||extract(epoch FROM updated_at)::text,'UTF8')),'hex') AS id,
            'care' AS kind, updated_at AS at
          FROM public.promises_cases WHERE owner_id=${owner} AND kind='care' AND status='responded'
            AND updated_at>now()-interval '90 days'
          UNION ALL
          SELECT encode(sha256(convert_to('partner-share:'||(item->>'moment'),'UTF8')),'hex'),
            'partnerShare',(item->>'sharedAt')::timestamptz FROM partner_links WHERE item->>'owner'='false'
          UNION ALL
          SELECT encode(sha256(convert_to('partner-check:'||(item->>'moment'),'UTF8')),'hex'),
            'partnerCheck',(item->>'sharedAt')::timestamptz FROM partner_links WHERE item->>'owner'='true' AND item->>'asked'='true'
          UNION ALL
          SELECT encode(sha256(convert_to('partner-call:'||(item->>'moment'),'UTF8')),'hex'),
            'partnerCall',(item->>'sharedAt')::timestamptz FROM partner_links WHERE item->>'owner'='true' AND item->>'callState'='requested'
          UNION ALL
          SELECT encode(sha256(convert_to('partner-prayer:'||(item->>'moment'),'UTF8')),'hex'),
            'partnerPrayer',(item->>'sharedAt')::timestamptz FROM partner_links WHERE item->>'owner'='true' AND item->>'prayed'='true'
        )
        SELECT e.id,e.kind,e.at,(r.event_id IS NOT NULL) AS read FROM events e
        LEFT JOIN public.promises_notification_reads r ON r.owner_id=${owner} AND r.event_id=e.id
        ORDER BY e.at DESC,e.id DESC LIMIT 500`;
      // The case RLS policy requires an explicitly scoped member role, even
      // when the same authenticated person also happens to be a staff member.
      // Never split the role setting and query across pooled connections.
      const [,rows]=await sql.transaction([ops,query]);
      if(!boardEnabled)return rows;
      const board=await sql`SELECT e.id,'boardPrayer' AS kind,e.at,e.thread,(r.event_id IS NOT NULL) AS read
        FROM public.promises_board_notification_events() e LEFT JOIN public.promises_notification_reads r ON r.owner_id=${owner} AND r.event_id=e.id`;
      return [...rows,...board].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||b.id.localeCompare(a.id)).slice(0,500);
    },
    async read(owner,ids) {
      if(!ids.length)return;
      const sql=await connect({userId:owner});
      await sql`INSERT INTO public.promises_notification_reads(owner_id,event_id)
        SELECT ${owner},value FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)
        ON CONFLICT(owner_id,event_id) DO NOTHING`;
      // Read-state retention is bounded. Cascading owner deletion removes all
      // receipts; expired source events never appear in the inbox.
      await sql`DELETE FROM public.promises_notification_reads
        WHERE owner_id=${owner} AND read_at<now()-interval '90 days'`;
    },
    async unread(owner,id) {
      const sql=await connect({userId:owner});
      await sql`DELETE FROM public.promises_notification_reads WHERE owner_id=${owner} AND event_id=${id}`;
    }
  };
}
