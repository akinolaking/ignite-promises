export function boardRepository(connect){return async ({userId,op,item,data,staff,knownMinister})=>{
  const sql=await connect({userId});
  const [,rows]=await sql.transaction([
   sql`SELECT set_config('app.ops_role',CASE WHEN ${staff} THEN 'board_admin' WHEN ${knownMinister} OR EXISTS(SELECT FROM public.promises_assignments WHERE user_id=${userId} AND scope='minister' AND accepted_at IS NOT NULL AND expires_at>now()) THEN 'board_minister' ELSE 'board_member' END,true)`,
   sql`SELECT public.promises_prayer_board(${op},${item}::uuid,${JSON.stringify(data)}::jsonb) AS result`]);
  return rows[0]?.result;
};}
