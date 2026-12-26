// All plans use the restricted runtime role. Both context variables expire at commit.
export function operationsRepository(connect) {
  async function run({userId,role,delegated=false,assignment=null}, prepare) {
    const sql = await connect({userId});
    const [, [decision], ...data] = await sql.transaction([
      sql`SELECT public.promises_set_context(${userId}, '', '')`,
      // Recheck a delegated grant inside the same transaction as the private read.
      assignment ? sql`SELECT set_config('app.ops_role', CASE WHEN EXISTS (
          SELECT 1 FROM public.promises_assignments WHERE user_id=${userId} AND invite_id=${assignment}::uuid
          AND scope=${role} AND accepted_at IS NOT NULL AND expires_at>now()
        ) THEN ${role} ELSE 'denied' END,true)` :
      delegated ? sql`SELECT set_config('app.ops_role', CASE WHEN EXISTS (
          SELECT 1 FROM public.promises_reviewers WHERE reviewer_id=${userId} AND expires_at>now()
        ) THEN 'reviewer' ELSE 'denied' END, true)` :
        sql`SELECT set_config('app.ops_role', ${role}, true)`,
      ...prepare(sql)
    ]);
    if ((assignment||delegated) && decision?.set_config!==role) throw Error('Access unavailable');
    return data;
  }
  const log = (sql,ctx,event,subject=null) => sql`
    INSERT INTO public.promises_ops_audit(actor_id, role, event, subject)
    VALUES (${ctx.userId}, ${ctx.role}, ${event}, ${subject})`;
  const consent = (sql,userId) => sql`
    SELECT version, training, updated_at AS "updatedAt" FROM public.promises_consents WHERE owner_id=${userId}`;
  const stats=sql=>sql`SELECT route, count(*)::int AS total,
    count(*) FILTER (WHERE status IN (401,403))::int AS denied,
    count(*) FILTER (WHERE status>=200 AND status<300)::int AS ok,
    count(*) FILTER (WHERE status>=500)::int AS failures,
    count(*) FILTER (WHERE status=429)::int AS throttled,
    percentile_disc(0.95) WITHIN GROUP (ORDER BY elapsed_ms) AS p95
    FROM public.promises_requests WHERE at>now()-interval '15 minutes' GROUP BY route ORDER BY total DESC`;
  const recent=sql=>sql`SELECT at,id,route,method,status,elapsed_ms AS ms FROM public.promises_requests ORDER BY at DESC LIMIT 60`;
  const incidentList=(sql,ctx)=>sql`SELECT id,category,priority,created_at AS opened,assigned_to IS NOT NULL AS claimed,
    assigned_to=${ctx.userId} AS mine,trace FROM public.promises_incidents
    WHERE resolved_at IS NULL ORDER BY priority DESC,created_at LIMIT 100`;
  const alertList=sql=>sql`SELECT * FROM public.promises_care_alerts ORDER BY (concern IS NOT NULL) DESC,due LIMIT 100`;
  return {
    async reviewList(ctx){
      const [rows]=await run(ctx,sql=>[
        sql`SELECT id,status,reason,assigned,started,finished FROM public.promises_review_list()`,
        log(sql,ctx,'independent.read')
      ]);
      return rows;
    },
    async reviewStep(ctx,id,status,reviewer=null,reason=null,version=null){
      const [[row]]=await run(ctx,sql=>[sql`
        SELECT public.promises_review_step(${id}::uuid,${status},${reviewer},${reason},${version}) AS changed`]);
      return row?.changed?{id,status}:null;
    },
    async step(ctx,id,command,info={}){
      const [[item]]=await run(ctx,sql=>[sql`
        SELECT public.promises_case_step(${id}::uuid,${command},${JSON.stringify(info)}::jsonb) AS changed`]);
      return item.changed?{id}:null;
    },
    async denied(userId,workspace){
      const ctx={userId,role:'member'};
      await run(ctx,sql=>[log(sql,ctx,'staff.denied',workspace)]);
    },
    async record({requestId,route,method,status,elapsedMs}) {
      await run({userId:'service:requests',role:'system'},sql=>[
        sql`SELECT public.promises_log_request(${requestId}::uuid,${route},${method},${status},${elapsedMs})`
      ]);
    },
    async policy(){
      const [flags]=await run({userId:'service:controls',role:'system'},sql=>[
        sql`SELECT provider,enabled FROM public.promises_controls`
      ]);
      return Object.fromEntries(flags.map(x=>[x.provider,x.enabled]));
    },
    async control(ctx,provider,enabled){
      const [[item]]=await run(ctx,sql=>[sql`
        WITH changed AS (
          UPDATE public.promises_controls SET enabled=${enabled},changed_at=now()
          WHERE provider=${provider} AND enabled<>${enabled} RETURNING provider,enabled
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'admin',${enabled?'provider.enabled':'provider.paused'},provider FROM changed
        ) SELECT * FROM changed`]);
      return item;
    },
    async ministers(ctx){
      const [active]=await run(ctx,sql=>[sql`
        SELECT user_id AS id,display_name AS name,ministry FROM public.promises_ministers_directory
        WHERE user_id<>${ctx.userId} ORDER BY display_name LIMIT 100`]);
      return active;
    },
    async assignment(ctx){
      const [[row]]=await run(ctx,sql=>[sql`
        SELECT invite_id AS id,scope,display_name AS name,ministry,accepted_at AS accepted,term_days AS days,expires_at AS expires
        FROM public.promises_assignments WHERE user_id=${ctx.userId} AND expires_at>now()`]);
      return row;
    },
    async applicationEligible(ctx){
      const sql=await connect({userId:ctx.userId});
      const [row]=await sql`SELECT (profile->>'age') ~ '^([2-9][0-9]|1[89]|1[01][0-9]|120)$' AS adult FROM public.promises_profiles WHERE owner_id=${ctx.userId}`;
      return row?.adult===true;
    },
    async application(ctx,action,{id=null,name=null,ministry=null,proof=null}={}){
      const [,[row]]=await run(ctx,sql=>[
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${ctx.userId},3114))`,
        action==='application'?sql`SELECT id,display_name AS name,ministry,proof,correction,submitted_at AS submitted
          FROM public.promises_ministry_applications WHERE owner_id=${ctx.userId}`:
        sql`WITH applied AS (
          INSERT INTO public.promises_ministry_applications(owner_id,display_name,ministry,proof,accepted_conduct,completed_training)
          SELECT ${ctx.userId},${name},${ministry},${proof},true,true WHERE ${action==='apply'} AND NOT EXISTS(
           SELECT 1 FROM public.promises_assignments WHERE user_id=${ctx.userId} AND expires_at>now())
          ON CONFLICT DO NOTHING RETURNING id
        ), cancelled AS (
          DELETE FROM public.promises_ministry_applications WHERE id=${id}::uuid AND owner_id=${ctx.userId} AND ${action==='cancelApplication'}
          RETURNING id
        ), changed AS (SELECT id FROM applied UNION ALL SELECT id FROM cancelled),
        logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'member',${action==='apply'?'minister.applied':'minister.cancelled'},id::text FROM changed
        ) SELECT id FROM changed`
      ]);
      return row;
    },
    async returnApplication(ctx,id,reason){
      const [[row]]=await run(ctx,sql=>[sql`
        WITH changed AS (
          UPDATE public.promises_ministry_applications SET correction=${reason} WHERE id=${id}::uuid AND correction IS NULL RETURNING id
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'admin','minister.returned',id::text FROM changed
        ) SELECT id FROM changed`]);
      return row;
    },
    async invite(ctx,{user,scope,name,ministry,checked,days,application}){
      const [,,[row]]=await run(ctx,sql=>[
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${user},3114))`,
        sql`DELETE FROM public.promises_assignments WHERE user_id=${user} AND expires_at<=now()`,
        sql`WITH candidate AS (
          SELECT id,display_name,ministry,correction FROM public.promises_ministry_applications WHERE owner_id=${user} FOR UPDATE
        ), changed AS (
          INSERT INTO public.promises_assignments(user_id,scope,display_name,ministry,verified,safeguarding_checked,approved_by,term_days)
          SELECT ${user},${scope},${name},${ministry},true,${checked},${ctx.userId},${days}::smallint
           WHERE (${application}::uuid IS NULL AND NOT EXISTS(SELECT 1 FROM candidate)) OR EXISTS (
              SELECT 1 FROM candidate WHERE id=${application}::uuid AND correction IS NULL
                AND display_name=${name} AND ministry=${ministry})
          ON CONFLICT DO NOTHING RETURNING invite_id AS id,user_id,scope,expires_at
        ), completed AS (
          DELETE FROM public.promises_ministry_applications WHERE id=${application}::uuid AND EXISTS(SELECT 1 FROM changed)
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'admin','staff.invited',user_id FROM changed
        ) SELECT id,scope,expires_at AS expires FROM changed`
      ]);
      return row;
    },
    async assignmentChange(ctx,id,action){
      const revoke=action==='offboard',event=revoke?'staff.revoked':action==='acceptInvite'?'staff.accepted':'staff.declined';
      const [[row]]=await run(ctx,sql=>[sql`
        WITH confirmed AS (
          UPDATE public.promises_assignments SET accepted_at=now(),induction_at=now(),expires_at=now()+term_days*interval '1 day'
            WHERE ${action==='acceptInvite'} AND user_id=${ctx.userId}
             AND invite_id=${id}::uuid AND expires_at>now() AND accepted_at IS NULL
            RETURNING user_id,scope
        ), removed AS (
          DELETE FROM public.promises_assignments
          WHERE ${action!=='acceptInvite'} AND invite_id=${id}::uuid
            AND (${revoke} OR (user_id=${ctx.userId} AND accepted_at IS NULL)) RETURNING user_id,scope
        ), changed AS (
          SELECT * FROM confirmed UNION ALL SELECT * FROM removed
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},${ctx.role},${event},user_id FROM changed
        ) SELECT scope FROM changed`]);
      return row;
    },
    async reroute(ctx,id,{requestId,recipient,payload}){
      const [[row]]=await run(ctx,sql=>[sql`SELECT public.promises_reroute(${id}::uuid,${requestId}::uuid,
        ${recipient},${JSON.stringify(payload)}::jsonb) AS id`]);
      return row?.id?{id:row.id,status:'open'}:null;
    },
    async safeguard(ctx){
      const [alerts]=await run(ctx,sql=>[alertList(sql),log(sql,ctx,'safeguarding.read')]);
      return alerts;
    },
    async escalate(ctx,id,take){
      const [[row]]=await run(ctx,sql=>[sql`
        WITH changed AS (SELECT public.promises_escalate(${id}::uuid,${take}) AS ok),
        logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},${ctx.role},${take?'care.claimed':'care.escalated'},${id} FROM changed WHERE ok
        ) SELECT ok FROM changed WHERE ok`]);
      return row;
    },
    async prompt(ctx,id){
      const [[row]]=await run(ctx,sql=>[sql`
        WITH changed AS (SELECT public.promises_prompt_handover(${id}::uuid) AS ok),
        logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},${ctx.role},'care.prompted',${id} FROM changed WHERE ok
        ) SELECT ok FROM changed WHERE ok`]);
      return row;
    },
    async submitResource(ctx,title,content){
      const [[row]]=await run(ctx,sql=>[sql`
        WITH changed AS (
          INSERT INTO public.promises_resources(author_id,title,content)
          SELECT ${ctx.userId},${title},${content} WHERE
            (SELECT count(*) FROM public.promises_resources WHERE author_id=${ctx.userId} AND submitted_at>now()-interval '1 day')<10
          RETURNING id,status
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'minister','resource.submitted',id::text FROM changed
        ) SELECT * FROM changed`]);
      return row;
    },
    async reviewResource(ctx,id,status){
      const [[row]]=await run(ctx,sql=>[sql`
        WITH changed AS (
          UPDATE public.promises_resources SET reviewed_by=${ctx.userId},reviewed_at=now(),status=${status},
            reviewed_rights=CASE WHEN ${status}::text='published' THEN true ELSE reviewed_rights END,
            checked_readability=CASE WHEN ${status}::text='published' THEN true ELSE checked_readability END
          WHERE id=${id}::uuid AND status=${status==='retired'?'published':'pending'} AND author_id<>${ctx.userId} AND to_jsonb(promises_resources)->>'faith' IS NULL
          RETURNING id,status
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'admin','resource.'||status,id::text FROM changed
        ) SELECT * FROM changed`]);
      return row;
    },
    async resolveLive(ctx,id){
      const [[row]]=await run(ctx,sql=>[sql`SELECT public.promises_ops_live_reports(${id}::uuid) AS result`]);
      return row.result;
    },
    async technical(ctx){
      const [incidents,health,events]=await run(ctx,sql=>[incidentList(sql,ctx),stats(sql),recent(sql),log(sql,ctx,'health.read')]);
      return {incidents,health,events};
    },
    async incident(ctx,{id=null,category=null,priority=null,action,trace=null,resolution=null}){
      const open=action==='incident',claim=action==='claimIncident';
      const [[row]]=await run(ctx,sql=>[sql`
        WITH opened AS (
          INSERT INTO public.promises_incidents(opened_by,category,priority,trace)
          SELECT ${ctx.userId},${category},${priority},${trace}::uuid WHERE ${open}
            AND (${trace}::uuid IS NULL OR EXISTS (SELECT 1 FROM public.promises_requests WHERE id=${trace}::uuid))
          RETURNING id
        ), changed AS (
          UPDATE public.promises_incidents SET assigned_to=${ctx.userId},
            resolved_at=CASE WHEN ${claim} THEN NULL ELSE now() END,
            resolution=${resolution},resolved_by=CASE WHEN ${claim} THEN NULL ELSE ${ctx.userId}::text END
          WHERE id=${id}::uuid AND resolved_at IS NULL AND NOT ${open}
            AND ((${claim} AND assigned_to IS NULL) OR
              (NOT ${claim} AND (assigned_to=${ctx.userId} OR ${ctx.role==='admin'})))
          RETURNING id
        ), done AS (
          SELECT * FROM changed UNION ALL SELECT * FROM opened
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},${ctx.role},${open?'incident.opened':claim?'incident.claimed':'incident.resolved'},id::text FROM done
        ) SELECT id FROM done`]);
      return row;
    },
    async consent(ctx) {
      const [[row]] = await run(ctx, sql => [consent(sql,ctx.userId)]);
      return row ?? null;
    },
    async home(ctx) {
      const [[current],requests,resources] = await run(ctx, sql => [
        consent(sql,ctx.userId),sql`
        SELECT id,status,kind,reply,recipient,created_at AS "createdAt",updated_at AS "updatedAt",
          CASE WHEN kind='care' THEN turns ELSE NULL END AS turns,
          CASE WHEN kind='care' THEN payload->>'message' END AS message,
          payload ? 'concern' AS stopped,payload ? 'reviewed' AS reviewed,
          payload->>'outcome' AS outcome,payload ? 'appealed' AS appealed,
          (kind='report' AND status='resolved' AND payload ? 'decisionBy' AND NOT payload ? 'appealed') AS "mayAppeal",
          id IN (SELECT id FROM public.promises_member_alerts) AS prompted
        FROM public.promises_cases WHERE owner_id=${ctx.userId} AND status <> 'withdrawn'
        ORDER BY created_at DESC LIMIT 50`,
        sql`SELECT id,title,content FROM public.promises_resources WHERE status='published' AND to_jsonb(promises_resources)->>'faith' IS NULL ORDER BY reviewed_at DESC LIMIT 20`
      ]);
      return {consent:current ?? null, requests,resources};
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
    async subscriptionCounts(ctx) {
      const [rows]=await run(ctx,sql=>[sql`SELECT provider,status,count FROM public.promises_ops_billing ORDER BY provider,status`]);
      return rows;
    },
    async dashboard(ctx) {
      const [[metrics],audit,staff,[streams],assignments,alerts,resources,incidents,health,events,controls,[trends],[live],applications] = await run(ctx, sql=>[
        sql`SELECT members,entries,rooms,reports,observed FROM public.promises_ops_summary`,
        sql`SELECT at,actor_id AS actor,role,event,subject FROM public.promises_ops_audit
          ORDER BY at DESC LIMIT 250`,
        sql`SELECT reviewer_id AS reviewer, expires_at AS "expiresAt"
            FROM public.promises_reviewers WHERE expires_at > now() ORDER BY expires_at`,
        sql`SELECT public.promises_ops_rooms() AS rooms`,
        sql`SELECT user_id AS "user",invite_id AS id,display_name AS name,scope,ministry,accepted_at AS accepted,
          approved_by AS approver,term_days AS days,induction_at AS induction,expires_at AS expires FROM public.promises_assignments WHERE expires_at>now() ORDER BY expires_at`,
        alertList(sql),
        sql`SELECT id,title,content,status,submitted_at AS submitted FROM public.promises_resources
          WHERE status IN ('pending','published') AND to_jsonb(promises_resources)->>'faith' IS NULL ORDER BY status,submitted_at LIMIT 100`,
        incidentList(sql,ctx),stats(sql),recent(sql),
        sql`SELECT provider,enabled,changed_at AS changed FROM public.promises_controls ORDER BY provider`,
        sql`SELECT * FROM public.promises_ops_trends`,
        sql`SELECT public.promises_ops_live_reports() AS reports`,
        sql`SELECT id,owner_id AS "user",display_name AS name,ministry,proof,submitted_at AS submitted
          FROM public.promises_ministry_applications WHERE correction IS NULL ORDER BY submitted_at LIMIT 100`,
        sql`WITH viewed AS (
           INSERT INTO public.promises_ops_audit(actor_id,role,event)
           SELECT ${ctx.userId},'admin','dashboard.read' WHERE NOT EXISTS(SELECT 1 FROM public.promises_ops_audit
           WHERE actor_id=${ctx.userId} AND event='dashboard.read' AND at>now()-interval '15 minutes')) SELECT 1`
      ]);
      if (!metrics) throw new Error('Overview unavailable');
      return {metrics, audit, staff, applications, rooms:streams.rooms,assignments,alerts,resources,incidents,health,events,controls,trends,liveReports:live.reports};
    },
    async stop(ctx,handle,reason) {
      const [[row]]=await run(ctx,sql=>[sql`SELECT public.promises_ops_stop(${handle},${reason}) AS stopped`]);
      return row.stopped ? row : null;
    },
    async access(ctx,reviewer) {
      const [[row]] = await run(ctx, sql => [sql`
        WITH removed AS (
          DELETE FROM public.promises_reviewers WHERE reviewer_id=${reviewer} RETURNING reviewer_id
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},'admin','reviewer.revoked',reviewer_id FROM removed
        ) SELECT reviewer_id AS reviewer FROM removed`]);
      return row;
    },
    async inbox(ctx) {
      const care=ctx.role==='minister';
      const [cases,,resources] = await run(ctx,sql=>[
        care ? sql`SELECT id,status,created_at AS "createdAt",
                 CASE WHEN status='accepted' THEN payload->>'message' END AS message,
                 CASE WHEN status='accepted' THEN turns END AS turns,
                 CASE WHEN status='accepted' THEN payload->>'language' END AS language,
                 CASE WHEN status='accepted' THEN payload->>'window' END AS "window",
                 updated_at+interval '24 hours' AS due
                 FROM public.promises_cases WHERE recipient=${ctx.userId} AND kind='care'
                   AND status IN ('open','accepted','responded') AND NOT (payload ? 'returned') ORDER BY updated_at LIMIT 100`
             : sql`SELECT id,status,created_at AS "createdAt",payload-'appealed'-'decisionBy' AS payload,
               payload ? 'appealed' AS appeal FROM public.promises_cases
                 WHERE kind='report' AND owner_id<>${ctx.userId} AND status IN ('open','flagged')
                 ORDER BY created_at LIMIT 100`,
        log(sql,ctx,care?'care.read':'reports.read'),
        ...(care?[sql`SELECT id,title,status,CASE WHEN status='rejected' THEN content END AS revision FROM public.promises_resources WHERE author_id=${ctx.userId} AND to_jsonb(promises_resources)->>'faith' IS NULL
           ORDER BY submitted_at DESC LIMIT 40`]:[])
      ]);
      return care?{cases,resources}:cases;
    },
    async change(ctx,{id,status,from,reply=null,outcome=null}) {
      const kind=ctx.role==='minister'?'care':'report';
      // Log only a successful state transition. A stale form cannot overwrite a withdrawal.
      const [[row]] = await run(ctx,sql=>[sql`
        WITH changed AS (
          UPDATE public.promises_cases SET status=${status}, updated_at=now(), reply=COALESCE(${reply},reply),
            payload=CASE WHEN ${status}::text='resolved' AND kind='report' THEN
              payload||jsonb_build_object('outcome',${outcome}::text,'decisionBy',
                encode(sha256(convert_to(id::text||${ctx.userId}::text,'UTF8')),'hex')) ELSE payload END
          WHERE id=${id}::uuid AND kind=${kind} AND status=ANY(${from}::text[])
            AND NOT (payload ? 'returned') AND owner_id<>${ctx.userId} AND (kind='report' OR recipient=${ctx.userId})
          RETURNING id,status
        ), logged AS (
          INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
          SELECT ${ctx.userId},${ctx.role},${(kind==='care'?'care.':'reports.')+status},id::text FROM changed
        ) SELECT id,status FROM changed`]);
      return row;
    }
  };
}
