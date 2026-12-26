import {randomUUID} from 'node:crypto';
export function faithRepository(connect){
 async function run(p,role,make){
  const uid=p?.userId||'faith:public',sql=await connect({userId:uid});
  const [,,, ...data]=await sql.transaction([
   sql`SELECT public.promises_set_context(${uid},'','')`,
   sql`SELECT set_config('app.today_role',${role==='admin'?'admin':role==='faith_author'?'editor':'member'},true)`,
   sql`SELECT set_config('app.ops_role',${role},true)`, ...make(sql)]);
  return data;
 }
 const log=(sql,p,event,subject)=>sql`INSERT INTO public.promises_today_audit(actor_id,event,subject) VALUES (${p.userId},${'faith.'+event},${subject}::uuid)`;
 function published(sql){
  return sql`SELECT r.id,r.title,r.content AS body, coalesce(r.faith,'{}'::jsonb) AS metadata,
   c.id AS "contributorId",coalesce(c.name,CASE WHEN r.editorial THEN 'Promises Editorial' ELSE 'Reviewed resource' END) AS author,c.avatar,
   r.reviewed_at AS "publishedAt",CASE WHEN r.feature_until>=current_date THEN r.feature_slot END AS featured
   FROM public.promises_resources r LEFT JOIN public.promises_today_contributors c ON c.id=r.contributor_id
   WHERE r.status='published' AND (r.contributor_id IS NULL OR c.active)
   ORDER BY (r.feature_until>=current_date AND r.feature_slot IS NOT NULL) DESC NULLS LAST,r.reviewed_at DESC LIMIT 200`;
 }
 return {
  async feed(p){
   const [items,bookmarks,followed,[profile]]=await run(p,'member',sql=>[published(sql),
    sql`SELECT resource_id AS id FROM public.promises_faith_bookmarks WHERE owner_id=${p?.userId||''}`,
    sql`SELECT contributor_id AS id FROM public.promises_today_follows WHERE owner_id=${p?.userId||''}`,sql`SELECT EXISTS(SELECT 1 FROM public.promises_today_contributors c WHERE public.promises_faith_author(c.id)) AS allowed`]);
   return {items,bookmarks:bookmarks.map(x=>x.id),followed:followed.map(x=>x.id),canAuthor:profile?.allowed===true};
  },
  async member(p,action,id){
   const follow=action==='follow'||action==='unfollow',add=action==='save'||action==='follow';
   const [rows]=await run(p,'member',sql=>[follow?
    add?sql`WITH inserted AS (INSERT INTO public.promises_today_follows(owner_id,contributor_id)
     SELECT ${p.userId},id FROM public.promises_today_contributors WHERE id=${id}::uuid AND active ON CONFLICT DO NOTHING)
     SELECT id FROM public.promises_today_contributors WHERE id=${id}::uuid AND active`:
    sql`DELETE FROM public.promises_today_follows WHERE owner_id=${p.userId} AND contributor_id=${id}::uuid RETURNING contributor_id`:
    add?sql`WITH inserted AS (INSERT INTO public.promises_faith_bookmarks(owner_id,resource_id)
     SELECT ${p.userId},r.id FROM public.promises_resources r LEFT JOIN public.promises_today_contributors c ON c.id=r.contributor_id
     WHERE r.id=${id}::uuid AND r.status='published' AND (r.contributor_id IS NULL OR c.active) ON CONFLICT DO NOTHING)
     SELECT r.id FROM public.promises_resources r LEFT JOIN public.promises_today_contributors c ON c.id=r.contributor_id
     WHERE r.id=${id}::uuid AND r.status='published' AND (r.contributor_id IS NULL OR c.active)`:
    sql`DELETE FROM public.promises_faith_bookmarks WHERE owner_id=${p.userId} AND resource_id=${id}::uuid RETURNING resource_id`]);
   return !add||rows.length>0;
  },
  async profile(p){const [[r]]=await run(p,'faith_author',sql=>[sql`SELECT c.id,c.name FROM public.promises_today_contributors c WHERE public.promises_faith_author(c.id)`]);return r},
  async editorial(p,admin){
   const [items,contributors]=await run(p,admin?'admin':'faith_author',sql=>[
    sql`SELECT r.id,r.title,r.content AS body,r.faith AS metadata,r.status,r.editorial,(r.author_id=${p.userId}) AS mine,r.feature_slot AS featured,r.feature_until AS "featureUntil",
    c.name AS author FROM public.promises_resources r LEFT JOIN public.promises_today_contributors c ON c.id=r.contributor_id
    WHERE r.faith IS NOT NULL ORDER BY r.submitted_at DESC LIMIT 200`,
    sql`SELECT c.id,c.name,(g.contributor_id IS NOT NULL) AS approved FROM public.promises_today_contributors c
    LEFT JOIN public.promises_faith_author_grants g ON c.id=g.contributor_id
    WHERE c.active AND (${admin} OR public.promises_faith_author(c.id)) ORDER BY c.name`]);
   return {role:admin?'admin':'contributor',items,contributors};
  },
  async grant(p,id,enabled){
   const [rows]=await run(p,'admin',sql=>[enabled?sql`WITH change AS (INSERT INTO public.promises_faith_author_grants(contributor_id)
    SELECT id FROM public.promises_today_contributors WHERE active AND id=${id}::uuid ON CONFLICT DO NOTHING),
    audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},'faith.grant',id FROM public.promises_today_contributors WHERE id=${id}::uuid AND active)
    SELECT id FROM public.promises_today_contributors WHERE id=${id}::uuid AND active`:
    sql`WITH change AS (DELETE FROM public.promises_faith_author_grants WHERE contributor_id=${id}::uuid RETURNING contributor_id),
    audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},'faith.revoke',contributor_id FROM change)
    SELECT contributor_id FROM change`]);
   return rows.length>0;
  },
  async write(p,admin,contributor,id,resource,submit,requestId=null){
   const target=id||requestId||randomUUID(),{title,body,...meta}=resource,status=submit?'pending':'draft';
   const [rows]=await run(p,admin?'admin':'faith_author',sql=>[id?sql`WITH changed AS (UPDATE public.promises_resources SET title=${title},content=${body},faith=${JSON.stringify(meta)}::jsonb,status=${status},
    reviewed_by=NULL,reviewed_at=NULL,reviewed_rights=NULL,checked_readability=NULL
    WHERE id=${target}::uuid AND author_id=${p.userId} AND status IN ('draft','rejected') RETURNING id),
    audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},${'faith.'+status},id FROM changed) SELECT id FROM changed
    UNION SELECT id FROM public.promises_resources WHERE id=${target}::uuid AND author_id=${p.userId} AND title=${title} AND content=${body} AND faith=${JSON.stringify(meta)}::jsonb AND status=${status}`:
    sql`WITH changed AS (INSERT INTO public.promises_resources(id,author_id,title,content,faith,contributor_id,editorial,status)
    SELECT ${target}::uuid,${p.userId},${title},${body},${JSON.stringify(meta)}::jsonb,${contributor}::uuid,${admin},${status}
    WHERE (SELECT count(*) FROM public.promises_resources WHERE author_id=${p.userId} AND submitted_at>now()-interval '1 day')<10 ON CONFLICT(id) DO NOTHING RETURNING id),
    audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},${'faith.'+status},id FROM changed) SELECT id FROM changed
    UNION SELECT id FROM public.promises_resources WHERE id=${target}::uuid AND author_id=${p.userId} AND title=${title} AND content=${body} AND faith=${JSON.stringify(meta)}::jsonb AND status=${status}`]);
   return rows.length>0;
  },
  async review(p,id,status){
   const [rows]=await run(p,'admin',sql=>[sql`WITH changed AS (UPDATE public.promises_resources SET status=${status},reviewed_by=${p.userId},reviewed_at=now(),
    reviewed_rights=CASE WHEN ${status}='published' THEN true ELSE reviewed_rights END,
    checked_readability=CASE WHEN ${status}='published' THEN true ELSE checked_readability END,
    feature_slot=NULL,feature_until=NULL
    WHERE id=${id}::uuid AND faith IS NOT NULL AND status=${status==='retired'?'published':'pending'}
    AND (author_id<>${p.userId} OR editorial) AND (${status}<>'published' OR contributor_id IS NULL OR EXISTS(
     SELECT 1 FROM public.promises_today_contributors c JOIN public.promises_faith_author_grants g ON g.contributor_id=c.id WHERE c.id=promises_resources.contributor_id AND c.active))
    RETURNING id), audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},${'faith.'+status},id FROM changed) SELECT id FROM changed
    UNION SELECT id FROM public.promises_resources WHERE id=${id}::uuid AND reviewed_by=${p.userId} AND faith IS NOT NULL AND status=${status}`]);
   return rows.length>0;
  },
  async feature(p,id,slot){
   const [_,rows]=await run(p,'admin',sql=>[sql`SELECT pg_advisory_xact_lock(39471998)`,
    sql`WITH target AS (SELECT id FROM public.promises_resources WHERE id=${id}::uuid AND status='published' AND faith IS NOT NULL
      AND (${slot}::text IS NULL OR (${slot}='book-month' AND faith->>'kind'='book') OR
      (${slot} IN ('message-week','message-month') AND faith->>'kind'='message'))),
     cleared AS (UPDATE public.promises_resources SET feature_slot=NULL,feature_until=NULL WHERE feature_slot=${slot}
     AND id<>${id}::uuid AND EXISTS(SELECT 1 FROM target)),
     changed AS (UPDATE public.promises_resources SET feature_slot=${slot},feature_until=CASE WHEN ${slot}::text IS NULL THEN NULL
     WHEN ${slot}='message-week' THEN current_date+(7-extract(isodow FROM current_date))::int ELSE (date_trunc('month',current_date)+interval '1 month')::date-1 END
     WHERE id IN (SELECT id FROM target) RETURNING id),
     audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},'faith.feature',id FROM changed) SELECT id FROM changed`]);
   return rows.length>0;
  }
 };
}
