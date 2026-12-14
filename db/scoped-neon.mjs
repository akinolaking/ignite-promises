// Supply the authenticated user or the parsed Live context, never the request body.
// Neon executes a transaction in one round trip, even with its HTTP driver.
export function scopedNeon(sql, context, env = process.env) {
  const production = (env.VERCEL_ENV ?? env.NODE_ENV) === 'production' ||
    env.APP_ORIGIN?.split(',').some(value => URL.parse(value.trim())?.origin === 'https://mypromises.xyz');
  const preview = (env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'feature/promises-edge-checkin') ||
    (env.VERCEL_PROJECT_ID === 'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b' && env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app');
  if (preview && env.NEON_PROJECT_ID !== 'rough-queen-87958143') throw Error('Wrong preview binding');
  const runtime = preview || URL.parse(env.DATABASE_URL)?.username === 'promises_runtime';
  if (!production && env.PROMISES_DB_ENFORCE !== 'true' && !runtime) return sql;

  const { userId, roomCode, tokenHash } = context ?? {};
  if (!runtime || !(userId || roomCode)) throw new Error('Database context unavailable');

  async function transaction(queries) {
    if (preview) {
      const results=await sql.transaction([
        sql`SET LOCAL ROLE promises_edge_app`,
        sql`SET LOCAL search_path=promises_edge,pg_catalog`,
        sql`SELECT promises_edge.promises_set_context(${userId ?? ''}, ${roomCode ?? ''}, ${tokenHash ?? ''})`,
        ...queries
      ]);
      return results.slice(3);
    }
    const [, ...results] = await sql.transaction([
      sql`SELECT public.promises_set_context(${userId ?? ''}, ${roomCode ?? ''}, ${tokenHash ?? ''})`,
      ...queries
    ]);
    return results;
  }

  // Keep tags lazy so closeRoom's two operations share a single transaction.
  // Reject queries prepared with a different context or an unscoped driver.
  const prepared = new WeakMap();
  const scoped = (strings, ...values) => {
    if(preview){
      // Rewrite static identifiers only. All user inputs remain parameters.
      const map=part=>part.replaceAll('public.promises_', 'promises_edge.promises_').replaceAll('promises_runtime','promises_edge_app');
      const parts=strings.map(map);
      strings=Object.assign(parts,{raw:strings.raw.map(map)});
    }
    const query = sql(strings, ...values);
    const operation = {
      then(resolve, reject) {
        return transaction([query]).then(([rows]) => rows).then(resolve, reject);
      }
    };
    prepared.set(operation, query);
    return operation;
  };
  scoped.transaction = operations => transaction(operations.map(op => {
    if (!prepared.has(op)) throw new TypeError('Mismatched database context');
    return prepared.get(op);
  }));
  return scoped;
}
