// Supply the authenticated user or the parsed Live context, never the request body.
// Neon executes a transaction in one round trip, even with its HTTP driver.
export function scopedNeon(sql, context, env = process.env) {
  const production = (env.VERCEL_ENV ?? env.NODE_ENV) === 'production' ||
    env.APP_ORIGIN?.split(',').some(value => URL.parse(value.trim())?.origin === 'https://mypromises.xyz');
  const runtime = URL.parse(env.DATABASE_URL)?.username === 'promises_runtime';
  if (!production && env.PROMISES_DB_ENFORCE !== 'true' && !runtime) return sql;

  const { userId, roomCode, tokenHash } = context ?? {};
  if (!runtime || !(userId || roomCode)) throw new Error('Database context unavailable');

  async function transaction(queries) {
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
