import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import live from './api/index.mjs';
import { liveHandler } from './server/modules/live/index.mjs';

async function request(handler, payload) {
  const get = typeof payload === 'string';
  const out = {};
  const req = {
    url: '/api/live' + (get ? '?' + payload : ''), method: get ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' }, body: get ? undefined : payload,
  };
  await handler(req, {
    setHeader(key, value) { out[key] = value; },
    status(code) { out.status = code; return this; },
    json(data) { out.data = data; },
  });
  assert.equal(out['Cache-Control'], 'private, no-store');
  return out;
}

const code = 'AB23CD';
const valid = { action: 'share', code, token: randomUUID(), theme: 'hope' };
const creation = { action: 'create', title: 'Sunday service', moodId: 'peaceful', requestId: randomUUID() };
const room = {
  code, title: creation.title, moodId: creation.moodId, expiresAt: '2027-01-03T15:00:00.000Z',
  ended: false, total: 4, counts: { hope: 3 },
};

test('live rejects unknown actions, private fields and invalid requests before reaching Neon', async () => {
  let calls = 0;
  const fail = () => { calls++; throw Error('unexpected call'); };
  const handler = liveHandler({ connect: fail, authenticate: fail });
  for (const body of [
    'code=' + code + '&token=abc', 'code=ABCDEF&code=ABCDEF', 'code=', 'code=123',
    { action: 'view', code }, { action: 'host', code },
    { ...valid, code: ['AB23CD'] }, { ...valid, userId: 'clerk-user' },
    { ...valid, theme: 'lonely' }, { ...valid, token: 'guessable' },
    { ...valid, transcript: 'my draft' }, { ...valid, reflection: 'my note' },
    { ...creation, title: '  ' }, { ...creation, title: 'a'.repeat(81) },
    { ...creation, title: '<iframe>' }, { ...creation, moodId: 'not-listed' },
    { ...creation, requestId: 'short' }, { ...creation, token: valid.token },
    { action: 'end', code, owner: 'someone else' },
  ]) {
    assert.equal((await request(handler, body)).status, 400);
  }
  assert.equal(calls, 0);
});

test('only a verified host can create, resume or end a session', async () => {
  for (const action of [creation, { action: 'resume', code }, { action: 'end', code }]) {
    assert.equal((await request(live, action)).status, 401);
  }
  let scope;
  const connect = async context => {
    scope = context;
    return async () => [{ ...room, owns: false }];
  };
  const otherHost = liveHandler({ connect, authenticate: async () => ({ userId: 'other' }) });
  assert.equal((await request(otherHost, { action: 'resume', code })).status, 403);
  assert.deepEqual(scope, { userId: 'other', roomCode: code, tokenHash: undefined });
});

test('guest reads and contributions never require an account or return identifiers', async () => {
  const args = [], scopes = [];
  const sql = async (parts, ...values) => {
    args.push(...values);
    if (parts[0].includes('promises_live_visit')) return [{response:{admitted:true}}];
    return [{ ...room, owns: null, owner_id: 'hidden', token_hash: 'hidden' }];
  };
  sql.transaction = queries => Promise.all(queries);
  const handler = liveHandler({
    connect: async context => { scopes.push(context); return sql; },
    authenticate: async () => { throw Error('guests do not authenticate'); },
  });
  const current={...room, admissionRequired:true,scheduled:false,startsAt:null};
  assert.deepEqual((await request(handler, 'code=' + code.toLowerCase())).data,
    {...current, moodId:null,total:0,counts:{}});
  assert.deepEqual((await request(handler, valid)).data, {...current,admitted:true});
  assert.deepEqual((await request(handler, { ...valid, theme: null })).data, {...current,admitted:true});
  assert.ok(args.includes(code));
  assert.ok(args.includes('hope'));
  const cleanToken = valid.token.replaceAll('-', '');
  assert.ok(!args.includes(cleanToken) && !args.includes(valid.token));
  const expected = createHash('sha256').update(code + '/' + cleanToken).digest('hex');
  assert.equal(args.filter(x => x === expected).length, 2);
  assert.deepEqual(scopes, [undefined, expected, expected].map(tokenHash => ({
    userId: null, roomCode: code, tokenHash
  })));
});

test('ended rooms are redacted and unknown rooms do not accept contributions', async () => {
  function store(error) {
    const sql=async parts=>parts[0].includes('promises_live_visit')?[{response:{error}}]:[{...room,ended:true}];
    sql.transaction=queries=>Promise.all(queries);
    return async()=>sql;
  }
  const handler = liveHandler({ connect: store('ended') });
  const result = await request(handler, 'code=' + code);
  assert.deepEqual(result.data, { ...room, ended: true, title: '', moodId: null, total: 0, counts: {} });
  assert.equal((await request(handler, valid)).status, 410);
  const missing = liveHandler({ connect: store('missing') });
  assert.equal((await request(missing, valid)).status, 404);
});
