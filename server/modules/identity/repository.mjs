// The database obtains the owner from the same restricted transaction as Journey.
// Neither procedure accepts a user ID, a table name or an unverified session claim.
export function privacyRepository(connect) {
  return {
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
