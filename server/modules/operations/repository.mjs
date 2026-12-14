// All plans use the restricted runtime role. Both context variables expire at commit.
export function operationsRepository(connect) {
  async function run({userId,role,delegated=false}, prepare) {
    const sql = await connect({userId});
    const [, , ...data] = await sql.transaction([
      sql`SELECT public.promises_set_context(${userId}, '', '')`,
      // Recheck a delegated grant inside the same transaction as the private read.
      delegated ? sql`SELECT set_config('app.ops_role', CASE WHEN EXISTS (
          SELECT 1 FROM public.promises_reviewers WHERE reviewer_id=${userId} AND expires_at>now()
        ) THEN 'reviewer' ELSE 'denied' END, true)` :
        sql`SELECT set_config('app.ops_role', ${role}, true)`,
      ...prepare(sql)
    ]);
    return data;
  }
  const log = (sql,ctx,event,subject=null) => sql`
    INSERT INTO public.promises_ops_audit(actor_id, role, event, subject)
    VALUES (${ctx.userId}, ${ctx.role}, ${event}, ${subject})`;
  const consent = (sql,userId) => sql`
    SELECT version, training, updated_at AS "updatedAt" FROM public.promises_consents WHERE owner_id=${userId}`;
  return {
    async consent(ctx) {
      const [[row]] = await run(ctx, sql => [consent(sql,ctx.userId)]);
      return row ?? null;
    },
    async home(ctx) {
      const [[current],requests] = await run(ctx, sql => [
        consent(sql,ctx.userId),sql`
        SELECT id, status, kind, reply, recipient, created_at AS "createdAt"
        FROM public.promises_cases WHERE owner_id=${ctx.userId} AND status <> 'withdrawn'
        ORDER BY created_at DESC LIMIT 50`
      ]);
      return {consent:current ?? null, requests};
    },
    async accept(ctx, version, training) {
      const [[row]] = await run(ctx, sql => [
        sql`INSERT INTO public.promises_consents(owner_id,version,training)
          VALUES (${ctx.userId},${version},${training})
          ON CONFLICT (owner_id) DO UPDATE SET version=EXCLUDED.version, training=EXCLUDED.training,
            updated_at=now(), accepted_at=CASE WHEN promises_consents.version=EXCLUDED.version
              THEN promises_consents.accepted_at ELSE now() END
          RETURNING version, training, updated_at AS "updatedAt"`,
        sql`INSERT INTO public.promises_consent_records(owner_id,version,training,terms,privacy)
          VALUES (${ctx.userId},${version},${training},true,true)`
      ]);
      return row;
    },
    async open(ctx,{requestId,kind,recipient,payload}) {
      const [, , [row]] = await run(ctx, sql => [
        // Serialise per-account submissions including the rate limit and retries.
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${ctx.userId},2017))`,
        sql`INSERT INTO public.promises_cases(owner_id, request_id, kind, recipient, payload)
          SELECT ${ctx.userId},${requestId}::uuid,${kind},${recipient},${JSON.stringify(payload)}::jsonb
          WHERE (SELECT count(*) FROM public.promises_cases
                 WHERE owner_id=${ctx.userId} AND created_at > now()-interval '1 hour') < 10
          ON CONFLICT (owner_id,request_id) DO NOTHING`,
        sql`SELECT id,status FROM public.promises_cases WHERE owner_id=${ctx.userId}
          AND kind=${kind} AND request_id=${requestId}::uuid
          AND recipient IS NOT DISTINCT FROM ${recipient} AND payload=${JSON.stringify(payload)}::jsonb`
      ]);
      return row;
    },
    async withdraw(ctx,id) {
      const [[row]] = await run(ctx, sql => [sql`
        UPDATE public.promises_cases SET status='withdrawn', payload='{}'::jsonb, reply=NULL, updated_at=now()
          WHERE owner_id=${ctx.userId} AND id=${id}::uuid RETURNING id,status`]);
      return row;
    },
    async reviewer(ctx) {
      const [[row]] = await run(ctx,sql=>[sql`
        SELECT 1 FROM public.promises_reviewers WHERE reviewer_id=${ctx.userId} AND expires_at > now()`]);
      return Boolean(row);
    },
    async dashboard(ctx) {
      const [[metrics],audit,staff,[streams]] = await run(ctx, sql=>[
        sql`SELECT members,entries,rooms,reports,observed FROM public.promises_ops_summary`,
        sql`SELECT at, actor_id AS actor, role, event, subject FROM public.promises_ops_audit ORDER BY at DESC LIMIT 80`,
        sql`SELECT reviewer_id AS reviewer, expires_at AS "expiresAt"
            FROM public.promises_reviewers WHERE expires_at > now() ORDER BY expires_at`,
        sql`SELECT public.promises_ops_rooms() AS rooms`
      ]);
      if (!metrics) throw new Error('Overview unavailable');
      return {metrics, audit, staff, rooms:streams.rooms};
    },
    async stop(ctx,handle,reason) {
      const [[row]]=await run(ctx,sql=>[sql`SELECT public.promises_ops_stop(${handle},${reason}) AS stopped`]);
      return row.stopped ? row : null;
    },
    async access(ctx,reviewer,grant) {
      const [[row]] = await run(ctx, sql => [
        sql`WITH changed AS (
          INSERT INTO public.promises_reviewers(reviewer_id,approved_by,expires_at)
          SELECT ${reviewer},${ctx.userId},now()+interval '30 days' WHERE ${grant}
          ON CONFLICT (reviewer_id) DO UPDATE
            SET approved_by=EXCLUDED.approved_by, expires_at=EXCLUDED.expires_at RETURNING reviewer_id
        ), removed AS (
          DELETE FROM public.promises_reviewers WHERE reviewer_id=${reviewer} AND NOT ${grant} RETURNING reviewer_id
        ), effective AS (
          SELECT reviewer_id FROM changed UNION ALL SELECT reviewer_id FROM removed
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'admin',${grant?'reviewer.granted':'reviewer.revoked'},reviewer_id FROM effective
        ) SELECT reviewer_id AS reviewer FROM effective`
      ]);
      return row;
    },
    async inbox(ctx) {
      const care=ctx.role==='minister';
      const [cases] = await run(ctx,sql=>[
        care ? sql`SELECT id,status,created_at AS "createdAt",
                 CASE WHEN status='accepted' THEN payload->>'message' END AS message
                 FROM public.promises_cases WHERE recipient=${ctx.userId} AND kind='care'
                   AND status IN ('open','accepted','responded') ORDER BY created_at LIMIT 100`
             : sql`SELECT id,status,created_at AS "createdAt",payload FROM public.promises_cases
                 WHERE kind='report' AND owner_id<>${ctx.userId} AND status IN ('open','flagged')
                 ORDER BY created_at LIMIT 100`,
        log(sql,ctx,care?'care.read':'reports.read')
      ]);
      return cases;
    },
    async change(ctx,{id,status,from,reply=null}) {
      const kind=ctx.role==='minister'?'care':'report';
      // Log only a successful state transition. A stale form cannot overwrite a withdrawal.
      const [[row]] = await run(ctx,sql=>[sql`
        WITH changed AS (
          UPDATE public.promises_cases SET status=${status}, updated_at=now(), reply=COALESCE(${reply},reply)
          WHERE id=${id}::uuid AND kind=${kind} AND status=ANY(${from}::text[])
            AND owner_id<>${ctx.userId} AND (kind='report' OR recipient=${ctx.userId})
          RETURNING id,status
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},${ctx.role},${(kind==='care'?'care.':'reports.')+status},id::text FROM changed
        ) SELECT id,status FROM changed`]);
      return row;
    }
  };
}
