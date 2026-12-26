import {randomUUID} from 'node:crypto';
export function todayRepository(connect,{enabled=false}={}) {
  async function run(p,role,make) {
    const uid=p?.userId||'today:public',sql=await connect({userId:uid});
    const [,,, ...results]=await sql.transaction([
      sql`SELECT public.promises_set_context(${uid},'','')`,
      sql`SELECT set_config('app.today_role',${role},true)`,
      sql`SELECT set_config('app.today_email',${p?.verifiedEmail?.toLowerCase()||''},true)`,
      ...make(sql)
    ]);
    return results;
  }
  const log=(sql,p,event,id)=>sql`INSERT INTO public.promises_today_audit(actor_id,event,subject) VALUES (${p.userId},${event},${id}::uuid)`;
  function cards(sql,start,end,owner=null){
    return sql`SELECT d.content || jsonb_build_object('id',d.id,'day',to_char(s.start_date+d.position,'YYYY-MM-DD'),
      'contributorId',c.id,'contributor',c.name,'ministry',c.ministry,'avatar',c.avatar,'series',s.title,'isDefault',s.is_default) AS card
      FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id
      JOIN public.promises_today_contributors c ON c.id=s.contributor_id
      WHERE s.status='published' AND c.active AND s.start_date+d.position BETWEEN ${start}::date AND ${end}::date
      AND (${owner}::text IS NULL OR EXISTS(SELECT 1 FROM public.promises_today_deliveries v WHERE v.owner_id=${owner} AND v.card_id=d.id AND v.day=s.start_date+d.position))
      ORDER BY s.start_date+d.position,d.id`;
  }
  return {
    async feed(p,start,end){
      const [rows,contributors,follows,assigned,stored,votes]=await run(p,'member',sql=>[
        cards(sql,start,end),
        sql`SELECT id,name,ministry,avatar FROM public.promises_today_contributors WHERE active ORDER BY name LIMIT 100`,
        sql`SELECT contributor_id AS id FROM public.promises_today_follows WHERE owner_id=${p?.userId||''}`,
        sql`SELECT card_id AS id,to_char(day,'YYYY-MM-DD') AS day FROM public.promises_today_deliveries WHERE owner_id=${p?.userId||''} AND day BETWEEN ${start}::date AND ${end}::date`,
        sql`SELECT snapshot AS card,saved_at AS "savedAt" FROM public.promises_today_saves WHERE owner_id=${p?.userId||''} ORDER BY saved_at DESC LIMIT 500`,
        ...(enabled?[sql`SELECT card_id AS id,direction FROM public.promises_today_votes v WHERE owner_id=${p?.userId||''} AND (
          EXISTS(SELECT 1 FROM public.promises_today_deliveries d WHERE d.owner_id=v.owner_id AND d.card_id=v.card_id AND d.day BETWEEN ${start}::date AND ${end}::date)
          OR EXISTS(SELECT 1 FROM public.promises_today_saves s WHERE s.owner_id=v.owner_id AND s.card_id=v.card_id))`]:[])
      ]);
      return {candidates:rows.map(r=>r.card),contributors,followed:follows.map(r=>r.id),assigned,...(enabled?{votes}:{}),saved:stored.map(r=>({...r.card,savedAt:r.savedAt}))};
    },
    async assign(p,chosen){
      if(!chosen.length)return;
      await run(p,'member',sql=>chosen.map(c=>sql`INSERT INTO public.promises_today_deliveries(owner_id,day,card_id)
         VALUES (${p.userId},${c.day}::date,${c.id}::uuid) ON CONFLICT DO NOTHING`));
    },
    async delivered(p,start,end){const [rows]=await run(p,'member',sql=>[cards(sql,start,end,p.userId)]);return rows.map(r=>r.card)},
    async follow(p,id,add){
      const [rows]=await run(p,'member',sql=>[add?sql`WITH changed AS (INSERT INTO public.promises_today_follows(owner_id,contributor_id)
        SELECT ${p.userId},id FROM public.promises_today_contributors WHERE id=${id}::uuid AND active ON CONFLICT DO NOTHING RETURNING contributor_id)
        SELECT id FROM public.promises_today_contributors WHERE id=${id}::uuid AND active`:
        sql`DELETE FROM public.promises_today_follows WHERE owner_id=${p.userId} AND contributor_id=${id}::uuid RETURNING contributor_id`]);
      return !add||rows.length>0;
    },
    async save(p,id,add,start,end){
      const [rows]=await run(p,'member',sql=>[add?sql`INSERT INTO public.promises_today_saves(owner_id,card_id,snapshot)
        SELECT ${p.userId},d.id,d.content||jsonb_build_object('id',d.id,'day',to_char(s.start_date+d.position,'YYYY-MM-DD'),
        'contributorId',c.id,'contributor',c.name,'ministry',c.ministry,'avatar',c.avatar,'series',s.title,'isDefault',s.is_default)
        FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id JOIN public.promises_today_contributors c ON c.id=s.contributor_id
        JOIN public.promises_today_deliveries v ON v.card_id=d.id AND v.owner_id=${p.userId} AND v.day=s.start_date+d.position
        WHERE d.id=${id}::uuid AND s.status='published' AND c.active AND s.start_date+d.position BETWEEN ${start}::date AND ${end}::date
        ON CONFLICT DO NOTHING RETURNING card_id`:sql`DELETE FROM public.promises_today_saves WHERE owner_id=${p.userId} AND card_id=${id}::uuid RETURNING card_id`]);
      if(!add||rows.length)return true;
      const [existing]=await run(p,'member',sql=>[sql`SELECT card_id FROM public.promises_today_saves WHERE owner_id=${p.userId} AND card_id=${id}::uuid`]);
      return existing.length>0;
    },
    async vote(p,id,direction){
      const [rows]=await run(p,'member',sql=>[direction===null?
        sql`DELETE FROM public.promises_today_votes WHERE owner_id=${p.userId} AND card_id=${id}::uuid RETURNING card_id`:
        sql`INSERT INTO public.promises_today_votes(owner_id,card_id,direction)
          SELECT ${p.userId},d.id,${direction} FROM public.promises_today_days d
          JOIN public.promises_today_series s ON s.id=d.series_id JOIN public.promises_today_contributors c ON c.id=s.contributor_id
          JOIN public.promises_today_deliveries v ON v.owner_id=${p.userId} AND v.card_id=d.id AND v.day=s.start_date+d.position
          WHERE d.id=${id}::uuid AND s.status='published' AND c.active AND s.start_date+d.position<=(now() AT TIME ZONE 'Europe/London')::date
          ON CONFLICT(owner_id,card_id) DO UPDATE SET direction=EXCLUDED.direction RETURNING card_id`]);
      return direction===null||rows.length>0;
    },
    async voteExport(p,after){
      const [rows]=await run(p,'member',sql=>[sql`SELECT card_id AS id,direction FROM public.promises_today_votes
        WHERE owner_id=${p.userId} AND (${after}::uuid IS NULL OR card_id>${after}::uuid) ORDER BY card_id LIMIT 501`]);
      const votes=rows.slice(0,500);
      return {votes,next:rows.length>500?votes.at(-1).id:null};
    },
    async profile(p){const [[r]]=await run(p,'editor',sql=>[sql`SELECT c.id,c.name,c.ministry,c.avatar FROM public.promises_today_access a JOIN public.promises_today_contributors c ON c.id=a.id WHERE a.owner_id=${p.userId} AND c.active`]);return r},
    async invited(p){if(!p.verifiedEmail)return false;const [[r]]=await run(p,'claim',sql=>[sql`SELECT id FROM public.promises_today_access WHERE email=${p.verifiedEmail.toLowerCase()} AND owner_id IS NULL`]);return Boolean(r)},
    async claim(p){
      const [[r]]=await run(p,'claim',sql=>[sql`SELECT public.promises_today_claim() AS id`]);
      return Boolean(r?.id);
    },
    async editorial(p,admin){
      const [contributors,series,audit,insights]=await run(p,admin?'admin':'editor',sql=>[
        sql`SELECT c.id,c.name,c.ministry,c.avatar,c.active,(a.owner_id IS NOT NULL) AS claimed,(a.id IS NULL) AS editorial
        FROM public.promises_today_contributors c LEFT JOIN public.promises_today_access a USING(id) WHERE ${admin} OR a.owner_id=${p.userId} ORDER BY c.name`,
        sql`SELECT s.id,s.contributor_id AS "contributorId",s.title,s.status,to_char(s.start_date,'YYYY-MM-DD') AS start,s.is_default AS "isDefault",
        (SELECT coalesce(jsonb_agg(d.content || jsonb_build_object('id',d.id) ORDER BY d.position),'[]'::jsonb) FROM public.promises_today_days d WHERE d.series_id=s.id) AS days
        FROM public.promises_today_series s WHERE ${admin} OR EXISTS(SELECT 1 FROM public.promises_today_access a WHERE a.id=s.contributor_id AND a.owner_id=${p.userId})
        ORDER BY s.created_at DESC LIMIT 200`,
        sql`SELECT actor_id AS actor,event,subject,at FROM public.promises_today_audit ORDER BY at DESC LIMIT 100`,
        ...(enabled?[sql`SELECT card_id AS "cardId",series_id AS "seriesId",day_position AS position,up,down FROM public.promises_today_vote_insights() ORDER BY series_id,day_position`]:[])
      ]);
      return {role:admin?'admin':'contributor',contributors,series,audit,...(enabled?{insights}:{})};
    },
    async invite(p,profile){
      const id=randomUUID();
      await run(p,'admin',sql=>[sql`INSERT INTO public.promises_today_contributors(id,name,ministry,avatar) VALUES (${id}::uuid,${profile.name},${profile.ministry},${profile.avatar})`,
        sql`INSERT INTO public.promises_today_access(id,email) VALUES (${id}::uuid,${profile.email})`,log(sql,p,'invite',id)]);
    },
    async submit(p,admin,contributor,title,days){
      const id=randomUUID();
      await run(p,admin?'admin':'editor',sql=>[sql`INSERT INTO public.promises_today_series(id,contributor_id,title) VALUES (${id}::uuid,${contributor}::uuid,${title})`,
        ...days.map((d,i)=>sql`INSERT INTO public.promises_today_days(series_id,position,content) VALUES (${id}::uuid,${i},${JSON.stringify(d)}::jsonb)`),log(sql,p,'submit',id)]);
    },
    async publish(p,id,start,isDefault){
      const [rows]=await run(p,'admin',sql=>[sql`WITH changed AS (
        UPDATE public.promises_today_series s SET status='published',start_date=${start}::date,is_default=${isDefault}
        WHERE s.id=${id}::uuid AND s.status='draft' AND (SELECT count(*) FROM public.promises_today_days d WHERE d.series_id=s.id)=7
        AND EXISTS(SELECT 1 FROM public.promises_today_contributors c WHERE c.id=s.contributor_id AND c.active) RETURNING s.id
      ), audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},'publish',id FROM changed)
      SELECT id FROM changed`]);
      return rows.length>0;
    },
    async revise(p,id,expected,reflection){
      const [[row]]=await run(p,'admin',sql=>[sql`SELECT public.promises_today_revise(${id}::uuid,${expected},${reflection}) AS ok`]);
      return row?.ok===true;
    },
    async retire(p,id){
      const [rows]=await run(p,'admin',sql=>[sql`WITH changed AS (UPDATE public.promises_today_series SET status='retired' WHERE id=${id}::uuid AND status='published' RETURNING id),
      audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},'retire',id FROM changed) SELECT id FROM changed`]);return rows.length>0;
    },
    async revoke(p,id){
      if(!enabled){
        const [rows]=await run(p,'admin',sql=>[sql`WITH changed AS (UPDATE public.promises_today_contributors SET active=false WHERE id=${id}::uuid AND active RETURNING id),
        audit AS (INSERT INTO public.promises_today_audit(actor_id,event,subject) SELECT ${p.userId},'revoke',id FROM changed) SELECT id FROM changed`]);return rows.length>0;
      }
      const [[row]]=await run(p,'admin',sql=>[sql`SELECT public.promises_today_revoke(${id}::uuid) AS ok`]);return row?.ok===true;
    }
  };
}
