// The database obtains the owner from the same restricted transaction as Journey.
// Neither procedure accepts a user ID, a table name or an unverified session claim.
export function privacyRepository(connect,boardEnabled=false) {
  return {
    async staffAudit(userId,event,subject=null){
      const sql=await connect({userId});
      await sql.transaction([sql`SELECT public.promises_set_context(${userId},'','')`,
        sql`SELECT set_config('app.ops_role','admin',true)`,
        sql`INSERT INTO public.promises_ops_audit(actor_id,role,event,subject) VALUES(${userId},'admin',${event},${subject})`]);
    },
    async staffProfileNames(userId,ids) {
      if(!Array.isArray(ids)||!ids.length||ids.length>25)return [];
      const sql=await connect({userId});
      const [,,rows]=await sql.transaction([
        sql`SELECT public.promises_set_context(${userId},'','')`,
        sql`SELECT set_config('app.ops_role','admin',true)`,
        sql`SELECT owner_id AS id,first_name AS name FROM public.promises_staff_profile_names(${JSON.stringify(ids)}::jsonb)`
      ]);
      return rows;
    },
    async endSharing(userId) {
      const sql=await connect({userId});
      if(boardEnabled){const [board]=await sql`SELECT public.promises_board_pause() AS quiet`;if(board?.quiet!==true)return false;}
      const [result]=await sql`SELECT public.promises_partner_quiet(true) AS quiet`;
      return result?.quiet===true;
    },
    async request(userId, proof) {
      const sql = await connect({userId});
      const [row] = await sql`SELECT public.promises_erase_request(${proof}) AS result`;
      return row?.result;
    },
    async confirm(userId, proof) {
      const sql = await connect({userId});
      const [row] = await sql`SELECT public.promises_erase_confirm(${proof}) AS result`;
      return row?.result;
    }
  };
}


export function staffMfaRepository(connect){
 return {
  async eligible(uid,email){
   const sql=await connect({userId:uid});
   const [row]=await sql`SELECT public.promises_staff_mfa_eligible(${email}) AS allowed`;
   return row?.allowed===true;
  }
 };
}
