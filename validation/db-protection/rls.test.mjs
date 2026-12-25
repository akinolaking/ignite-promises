import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { neon, neonConfig } from '@neondatabase/serverless';
import { scopedNeon } from '../../db/scoped-neon.mjs';
import { liveHandler } from '../../server/modules/live/index.mjs';
import { createApp } from '../../server/app.mjs';

const { PGlite } = createRequire(new URL('../native/package.json', import.meta.url))('@electric-sql/pglite');
const env = { VERCEL_ENV: 'production', DATABASE_URL: 'postgresql://promises_runtime@database.invalid/demo' };
const ddl = name => readFile(new URL('../../db/' + name + '.sql', import.meta.url), 'utf8');

test('production rejects missing identity, missing login or a privileged connection', () => {
  const raw = neon(env.DATABASE_URL);
  assert.throws(() => scopedNeon(raw, undefined, env));
  assert.throws(() => scopedNeon(raw, {userId: 'alice'}, {VERCEL_ENV: 'production'}));
  assert.throws(() => scopedNeon(raw, {userId: 'alice'}, {
    NODE_ENV: 'production', DATABASE_URL: 'postgresql://owner@database.invalid/demo'
  }));
  assert.throws(() => scopedNeon(raw, {userId: 'alice'}, {APP_ORIGIN: 'https://mypromises.xyz'}));
  assert.throws(() => scopedNeon(raw, {}, {PROMISES_DB_ENFORCE: 'true'}));
  assert.equal(scopedNeon(raw, undefined, {}), raw);
});

test('production role on a reused PostgreSQL connection', async t => {
  const db = new PGlite();
  const originalFetch = neonConfig.fetchFunction;
  t.after(async () => { neonConfig.fetchFunction = originalFetch; await db.close(); });
  for (const name of ['schema', 'live', 'production', 'production', 'live-audio', 'operations', 'pro-access', 'pro-access']) await db.exec(await ddl(name));

  // Keep the actual Neon driver and transaction serialization. Route each HTTP
  // batch to a local PGlite transaction, returning unparsed PostgreSQL fields.
  const parsers = Object.fromEntries([16, 20, 23, 25, 114, 1184, 3802].map(id => [id, x => x]));
  const batches = [];
  neonConfig.fetchFunction = async (_, {body}) => {
    const {queries} = JSON.parse(body);
    assert.match(queries[0].query, /^SELECT public\.promises_set_context/);
    batches.push(queries);
    try {
      return Response.json(await db.transaction(async tx => {
        const results = [];
        for (const {query, params} of queries) {
          results.push(await tx.query(query, params, {rowMode: 'array', parsers}));
        }
        return {results};
      }));
    } catch ({code, message}) {
      return Response.json({code, message}, {status: 400});
    }
  };
  const raw = neon(env.DATABASE_URL);
  const connect = ctx => scopedNeon(raw, ctx, env);
  const alice = connect({userId: 'alice'}), bob = connect({userId: 'bob'});
  const denied = operation => assert.rejects(async () => await operation, {code: '42501'});
  await assert.rejects(async () => await alice`SELECT 1`, /Database isolation unavailable/);
  await db.exec('SET ROLE promises_runtime');

  await t.test('profile and entry upserts, cross-account access and pooled transactions', async () => {
    const saveProfile = (sql, id, profile) => sql`
      INSERT INTO promises_profiles (owner_id, profile) VALUES (${id}, ${JSON.stringify(profile)}::jsonb)
      ON CONFLICT (owner_id) DO UPDATE SET profile = promises_profiles.profile || EXCLUDED.profile
      RETURNING profile`;
    const saveEntry = (sql, id, note) => sql`
      INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection)
      VALUES (${id}, '2026-01-01', 'sad', 'Psalm 147:3', ${note})
      ON CONFLICT (owner_id, day) DO UPDATE
        SET mood_id = EXCLUDED.mood_id, ref = EXCLUDED.ref,
            reflection = COALESCE(NULLIF(EXCLUDED.reflection, ''), promises_entries.reflection)
      RETURNING id, mood_id, day::text, ref, reflection, created_at`;

    await saveProfile(alice, 'alice', {goal: 3});
    assert.deepEqual(await saveProfile(alice, 'alice', {scene:'night'}), [{profile:{goal:3, scene:'night'}}]);
    await saveProfile(bob, 'bob', {goal: 6});
    await saveEntry(alice, 'alice', 'first');
    assert.equal((await saveEntry(alice, 'alice', ''))[0].reflection, 'first');
    await saveEntry(bob, 'bob', 'second');
    assert.deepEqual(await Promise.all([
      alice`SELECT reflection FROM promises_entries`, bob`SELECT reflection FROM promises_entries`
    ]), [[{reflection:'first'}], [{reflection:'second'}]]);
    assert.deepEqual(await bob`SELECT profile FROM promises_profiles`, [{profile:{goal:6}}]);
    assert.deepEqual((await db.query('SELECT owner_id FROM promises_entries')).rows, []);
    await denied(saveEntry(alice, 'bob', 'invalid'));
    await denied(saveProfile(alice, 'bob', {goal: 1}));
    await denied(alice`UPDATE promises_entries SET owner_id = 'bob'`);
    await denied(alice`DELETE FROM promises_profiles`);
    await denied(alice`TRUNCATE promises_entries`);
    assert.throws(() => alice.transaction([bob`SELECT 1`]), /Mismatched/);
    await denied(alice.transaction([
      alice`DELETE FROM promises_entries`, alice`DELETE FROM promises_profiles`
    ]));
    assert.deepEqual((await db.query('SELECT owner_id FROM promises_profiles')).rows, []);
    assert.deepEqual(await alice`DELETE FROM promises_entries RETURNING owner_id`, [{owner_id:'alice'}]);
    assert.deepEqual(await bob`SELECT reflection FROM promises_entries`, [{reflection:'second'}]);
  });

  await t.test('the same API isolates both accounts across profile, journal and deletion routes', async () => {
    const handler = createApp({
      connect, hasDatabase: () => true,
      clerk: {
        billingEnabled: () => false,
        verify: async ({ authorization }) => ({ userId: authorization, user: {} })
      }
    });
    async function request(user, route, method = 'GET', body) {
      let status, result;
      const headers = { authorization: user, 'content-type': 'application/json' };
      await handler({ method, body, headers, url: '/api?__action=' + route }, {
        setHeader() {}, status(n) { status = n; return this; }, json(x) { result = x; }
      });
      assert.equal(status, 200, JSON.stringify(result));
      return result;
    }
    for (const name of ['case-one', 'case-two']) {
      await request(name, 'me', 'PUT', { profile: { name } });
      await request(name, 'entries', 'POST', {
        day: new Date().toISOString().slice(0,10), moodId: 'worried', ref: 'Psalm 46:1', reflection: name
      });
    }
    const read = user => request(user, 'me');
    for (const name of ['case-one', 'case-two']) {
      const { history, profile, sync } = await read(name);
      assert.equal(sync, true);
      assert.deepEqual(profile, { name });
      assert.deepEqual(history.map(row => row.reflection), [name]);
    }
    await request('case-one', 'entries', 'DELETE');
    assert.deepEqual((await read('case-one')).history, []);
    assert.equal((await read('case-two')).history[0].reflection, 'case-two');
    assert.deepEqual((await db.query('SELECT * FROM promises_entries')).rows, []);
  });

  await t.test('Live handler protects room scope, guest votes and host closure', async () => {
    const handler = liveHandler({connect, authenticate: async req => ({userId: req.userId})});
    async function request(body, userId = 'alice', expected = 200) {
      const method = typeof body === 'string' ? 'GET' : 'POST';
      const url = method === 'GET' ? '/api/live?code=' + body : '/api/live';
      let status, result;
      await handler({body, method, url, userId, headers:{'content-type':'application/json'}}, {
        setHeader() {}, status(code) {status = code; return this;}, json(value) {result = value;}
      });
      assert.equal(status, expected, JSON.stringify(result));
      return result;
    }
    const create = {action:'create', title:'Morning service', requestId:'a'.repeat(32)};
    const {code} = await request(create);
    assert.equal((await request(create)).code, code);
    const other = await request(create, 'bob');
    assert.notEqual(other.code, code);
    assert.equal((await request(code)).title, create.title);
    await request({action:'end', code}, 'bob', 403);
    assert.equal((await request({action:'resume', code})).ended, false);
    const share = {action:'share', code, token:'b'.repeat(32), theme:'hope'};
    for (const [i, ch] of ['b','c','d'].entries()) {
      const room = await request({...share, token:ch.repeat(32)});
      assert.equal(room.total, i+1);
      assert.deepEqual(room.counts, i===2 ? {hope:3} : {});
    }
    assert.equal((await request(create)).total, 3);
    assert.deepEqual((await request({...share, theme:'comfort'})).counts, {});
    assert.equal((await request({...share, theme:null})).total, 2);
    const guest = connect({roomCode: code, tokenHash:'f'.repeat(64)});
    assert.deepEqual(await guest`SELECT code FROM promises_live_sessions`, [{code}]);
    assert.deepEqual(await guest`SELECT owner_id FROM promises_profiles`, []);
    assert.deepEqual(await guest`DELETE FROM promises_live_themes RETURNING code`, []);
    await denied(guest`UPDATE promises_live_sessions SET ended_at=now()`);
    await denied(guest`INSERT INTO promises_live_themes(code, token_hash, theme)
                       VALUES (${code}, ${'e'.repeat(64)}, 'hope')`);
    assert.equal((await request({action:'end', code})).ended, true);
    assert.equal(batches.at(-2).length, 3, 'context + close + vote cleanup in one batch');
    assert.deepEqual(await guest`SELECT theme FROM promises_live_themes`, []);
    await request(share, undefined, 410);
    assert.equal((await request(other.code)).ended, false);
    assert.deepEqual((await db.query('SELECT code FROM promises_live_sessions')).rows, []);
  });

  await t.test('a second permissive policy aborts migration without weakening existing protection', async () => {
    await db.exec('RESET ROLE; CREATE POLICY unrelated ON promises_profiles USING (true)');
    await assert.rejects(db.exec(await ddl('production')), /Review existing permissive policies/);
    await db.exec('ROLLBACK; DROP POLICY unrelated ON promises_profiles; SET ROLE promises_runtime');
    assert.deepEqual(await bob`SELECT profile FROM promises_profiles`, [{profile:{goal:6}}]);
  });

  await t.test('a disabled policy table stops scoped queries', async () => {
    await db.exec('RESET ROLE; ALTER TABLE promises_entries DISABLE ROW LEVEL SECURITY; SET ROLE promises_runtime;');
    await assert.rejects(async () => await bob`SELECT * FROM promises_entries`, /Database isolation unavailable/);
  });
});
