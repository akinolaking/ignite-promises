import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {checkDay,reflectionWords} from '../server/modules/today/service.mjs';

// Owner-reviewed data revision, not a re-import. Validate the calendar and
// match every original card before writing any current reflection.
export async function revisionRows(){
  const calendar=JSON.parse(await readFile(new URL('../content/today/calendar.json',import.meta.url),'utf8'));
  if(calendar.length!==12)throw Error('Review the existing Today calendar');
  const rows=[];
  for(const week of calendar){
    const content=JSON.parse(await readFile(new URL('../content/today/'+week.file,import.meta.url),'utf8'));
    if(content.title!==week.title||content.days.length!==7)throw Error('Review the existing Today series and dates');
    for(const [position,raw] of content.days.entries()){
      const {reflection,...original}=checkDay(raw);
      if(reflectionWords(reflection)<150||reflectionWords(reflection)>250)throw Error('Incomplete reflection: '+raw.title);
      rows.push({start:week.proposedFriday,series:week.title,contributor:week.contributor,position,original,reflection});
    }
  }
  if(rows.length!==84||new Set(rows.map(x=>x.reflection)).size!==84||new Set(rows.map(x=>x.start+':'+x.position)).size!==84)
    throw Error('Expected all 84 distinct, complete reflections');
  return rows;
}
export async function todayReflectionSQL(){
  const rows=JSON.stringify(await revisionRows());
  if(rows.includes('$today_content$'))throw Error('Unexpected SQL quote marker');
  return `-- Owner-only revision; never execute against a partially populated calendar.
LOCK TABLE public.promises_today_days IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE promises_today_reflection_stage (
 start date NOT NULL,series text NOT NULL,contributor text NOT NULL,position integer NOT NULL,
 original jsonb NOT NULL,reflection text NOT NULL,card_id uuid,PRIMARY KEY(start,position)
) ON COMMIT DROP;
INSERT INTO promises_today_reflection_stage(start,series,contributor,position,original,reflection)
 SELECT start,series,contributor,position,original,reflection FROM jsonb_to_recordset(
  $today_content$${rows}$today_content$::jsonb) AS x(start date,series text,contributor text,position integer,original jsonb,reflection text);
DO $verify_today$
BEGIN
 IF (SELECT count(*) FROM promises_today_reflection_stage)<>84
 OR EXISTS(SELECT 1 FROM promises_today_reflection_stage stage WHERE (
 SELECT count(*) FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id
 JOIN public.promises_today_contributors c ON c.id=s.contributor_id
 WHERE s.status='published' AND s.start_date=stage.start AND s.title=stage.series AND c.name=stage.contributor
 AND d.position=stage.position AND d.content-'reflection'=stage.original
 AND (NOT(d.content ? 'reflection') OR d.content->>'reflection'=stage.reflection))<>1)
 THEN RAISE EXCEPTION 'Today calendar differs; no reflections changed'; END IF;
END $verify_today$;
UPDATE promises_today_reflection_stage stage SET card_id=d.id
 FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id
 JOIN public.promises_today_contributors c ON c.id=s.contributor_id
 WHERE s.status='published' AND s.start_date=stage.start AND s.title=stage.series AND c.name=stage.contributor
 AND d.position=stage.position AND d.content-'reflection'=stage.original;
INSERT INTO public.promises_today_revisions(card_id,previous_content,reflection)
 SELECT d.id,d.content,stage.reflection FROM public.promises_today_days d JOIN promises_today_reflection_stage stage ON stage.card_id=d.id
 WHERE NOT(d.content ? 'reflection');
UPDATE public.promises_today_days d SET content=d.content||jsonb_build_object('reflection',stage.reflection)
 FROM promises_today_reflection_stage stage WHERE d.id=stage.card_id AND NOT(d.content ? 'reflection');
DO $verify_today$
BEGIN
 IF (SELECT count(*) FROM public.promises_today_days d JOIN promises_today_reflection_stage stage ON stage.card_id=d.id
 WHERE d.content='{}'::jsonb||stage.original||jsonb_build_object('reflection',stage.reflection))<>84
 THEN RAISE EXCEPTION 'Today revision verification failed'; END IF;
END $verify_today$;
`;
}
export async function todayReflectionTransaction(){
 return `BEGIN;
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='6s';
SET LOCAL statement_timeout='40s';
DO $verify_today_owner$
BEGIN
 IF current_database()<>'neondb' OR current_user<>'neondb_owner' OR session_user<>current_user
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.promises_today_days'::regclass AND relowner=current_user::regrole)
 THEN RAISE EXCEPTION 'Check owner-only production binding'; END IF;
END $verify_today_owner$;
${await todayReflectionSQL()}
COMMIT;`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(await todayReflectionTransaction());
