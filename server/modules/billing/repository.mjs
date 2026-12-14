// Every tag runs inside the existing transaction-scoped Neon adapter. No
// checkout sends the member ID outside Neon. Provider IDs are not credentials.
export function billingRepository(connect, live = false) {
  const byUser = async userId => {
    const query = await connect({userId});
    if (!live) return query;
    // Only static SQL fragments are mapped. Never rewrite values or derive a table name from input.
    return (parts,...values) => {
      const paid = parts.map(part=>part.replaceAll('promises_test_checkouts','promises_paid_checkouts')
        .replaceAll('promises_test_billing_events','promises_paid_billing_events'));
      return query(Object.assign(paid,{raw:[...paid]}),...values);
    };
  };
  async function get(owner) {
    const sql = await byUser(owner);
    const [row] = await sql`SELECT * FROM promises_test_checkouts WHERE owner_id=${owner}`;
    return row;
  }
  return {
    get,
    async claim() {
      const sql=await byUser(live ? 'sweep:billing:paid' : 'sweep:billing:test');
      return live ? sql`SELECT gateway,reference FROM public.promises_claim_paid_checkouts()`
        : sql`SELECT gateway,reference FROM public.promises_claim_test_checkouts()`;
    },
    async hasTestAccess(owner) {
      const sql = await byUser(owner);
      const [row] = await sql`SELECT EXISTS(
        SELECT 1 FROM promises_test_checkouts
        WHERE owner_id=${owner} AND state='active' AND paid_until>now()
          AND payment_id IS NOT NULL AND provider IN ('stripe','paystack','googleplay')
      ) AS entitled`;
      return row?.entitled === true;
    },
    async locatePlay(digest) {
      if (live || !/^[a-f0-9]{64}$/.test(digest)) return;
      const sql=await byUser('hook:play:'+digest);
      const [row]=await sql`SELECT * FROM promises_test_checkouts WHERE provider='googleplay' AND session_id=${digest}`;
      return row;
    },
    async locate(provider, id) {
      const sql = await byUser('hook:' + provider + ':' + id);
      const [row] = await sql`SELECT * FROM promises_test_checkouts WHERE provider=${provider}
        AND (attempt_id::text=${id} OR customer_id=${id} OR payment_id=${id})`;
      return row;
    },
    async reserve(owner, provider, attempt) {
      const sql = await byUser(owner);
      const [row] = await sql`INSERT INTO promises_test_checkouts(owner_id, provider, attempt_id)
        VALUES(${owner}, ${provider}, ${attempt}::uuid)
        ON CONFLICT(owner_id) DO UPDATE SET
          provider=excluded.provider, attempt_id=excluded.attempt_id, state='starting',
          session_id=NULL, customer_id=NULL, payment_id=NULL, plan_code=NULL,
          redirect_url=NULL, paid_until=NULL, changed_at=now(), next_review_at=now(), revision=0
        WHERE promises_test_checkouts.state='expired' OR
          (promises_test_checkouts.state='starting' AND promises_test_checkouts.changed_at < now()-
             CASE WHEN promises_test_checkouts.provider='googleplay' THEN interval '15 minutes' ELSE interval '2 minutes' END)
        RETURNING *`;
      return row;
    },
    async linkPlay(row,digest) {
      const sql=await byUser(row.owner_id);
      const [saved]=await sql`UPDATE promises_test_checkouts SET
        state='paused',session_id=${digest},changed_at=now(),revision=revision+1
        WHERE owner_id=${row.owner_id} AND attempt_id=${row.attempt_id}::uuid
          AND provider='googleplay' AND state='starting' RETURNING *`;
      if (!saved) throw new Error('Play receipt state changed');
      return saved;
    },
    async finish(row, checkout) {
      const sql = await byUser(row.owner_id);
      const [saved] = await sql`UPDATE promises_test_checkouts SET
        session_id=${checkout?.id ?? null}, redirect_url=${checkout?.url ?? null},
        plan_code=${checkout?.plan ?? null}, state=${checkout ? 'open' : 'expired'},
        changed_at=now(), revision=revision+1
        WHERE owner_id=${row.owner_id} AND attempt_id=${row.attempt_id}::uuid AND state='starting'
        RETURNING *`;
      if (!saved) throw new Error('Checkout state changed');
      return saved;
    },
    async apply(row, status, event) {
      const sql = await byUser(row.owner_id);
      // The lock and version prevent a delayed older response overwriting a
      // newer one. A concurrent loser must re-fetch the provider's state.
      const [saved] = await sql`WITH current_attempt AS (
        SELECT owner_id,provider,attempt_id FROM promises_test_checkouts
        WHERE owner_id=${row.owner_id} AND attempt_id=${row.attempt_id}::uuid
          AND revision=${row.revision} FOR UPDATE
      ), received AS (
        INSERT INTO promises_test_billing_events(owner_id,provider,attempt_id,event_id)
        SELECT owner_id,provider,attempt_id,${event} FROM current_attempt
        ON CONFLICT(provider,event_id) DO NOTHING RETURNING attempt_id
      )
      UPDATE promises_test_checkouts AS c SET state=${status.state},
        session_id=CASE WHEN c.provider='googleplay' THEN coalesce(${status.replacement ?? null},c.session_id) ELSE c.session_id END,
        customer_id=coalesce(${status.customer ?? null},c.customer_id),
        payment_id=coalesce(${status.payment ?? null},c.payment_id),
        paid_until=${status.until ?? null}::timestamptz,
        redirect_url=CASE WHEN ${status.state}='open' THEN c.redirect_url ELSE NULL END,
        revision=c.revision+1, changed_at=now()
      FROM received WHERE c.attempt_id=received.attempt_id RETURNING c.*`;
      if (saved) return saved;
      const [processed] = await sql`SELECT 1 FROM promises_test_billing_events
        WHERE provider=${row.provider} AND event_id=${event} AND owner_id=${row.owner_id}`;
      if (!processed) throw new Error('Checkout state changed');
      return get(row.owner_id);
    },
    async plan(claim, provision) {
      const sql = await byUser('plan:paystack');
      const [lock] = await sql`INSERT INTO promises_test_plan(singleton, claim) VALUES(true,${claim}::uuid)
        ON CONFLICT(singleton) DO UPDATE SET claim=excluded.claim, claimed_at=now()
        WHERE promises_test_plan.plan_code IS NULL AND promises_test_plan.claimed_at < now()-interval '2 minutes'
        RETURNING claim`;
      if (lock) {
        let code;
        try { code = await provision(); }
        catch (error) {
          // An explicit retry can recheck the gateway after a failed request.
          // Do not clear another request's active lease.
          await sql`UPDATE promises_test_plan SET claimed_at=now()-interval '3 minutes'
            WHERE claim=${claim}::uuid AND plan_code IS NULL`;
          throw error;
        }
        await sql`UPDATE promises_test_plan SET plan_code=${code} WHERE claim=${claim}::uuid`;
      }
      const [current] = await sql`SELECT plan_code FROM promises_test_plan WHERE singleton`;
      if (!current?.plan_code) throw Object.assign(new Error('Waiting for plan'), { code:'plan_busy' });
      return current.plan_code;
    }
  };
}
