import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createJourney } from '../../server/modules/journey/index.mjs';
import { router } from '../../server/shared/http.mjs';
import { downloadJourney } from '../../modules/journey/index.mjs';

const { PGlite } = createRequire(new URL('../native/package.json', import.meta.url))('@electric-sql/pglite');
const day = offset => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
const entry = { moodId: 'worried', ref: 'Psalm 46:1' };

test('real SQL on PostgreSQL enforces history, protects long reflections and paginates owner exports', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['schema','live','production','journal','journal']) {
    await db.exec(await readFile(new URL('../../db/' + file + '.sql', import.meta.url), 'utf8'));
  }
  await db.exec(`
    INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection)
      SELECT 'member', CURRENT_DATE - n, 'worried', 'Psalm 46:1', 'note ' || n
      FROM generate_series(0,400) AS n;
    INSERT INTO promises_entries (owner_id, day, mood_id, ref, reflection)
      VALUES ('outsider', CURRENT_DATE, 'worried', 'Psalm 46:1', 'never share');
    SET ROLE promises_runtime;`);
  const connect = ({ userId }) => (strings, ...values) => db.transaction(async tx => {
    await tx.query("SELECT public.promises_set_context($1, '', '')", [userId]);
    const query = strings.reduce((sql, part, i) => sql + (i ? '$' + i : '') + part, '');
    return (await tx.query(query, values)).rows;
  });
  const app = router([createJourney({
    connect, hasDatabase: () => true,
    authenticate: async ({ id, paid }, withAccess) => ({ userId: id, adFree: withAccess && paid })
  }).routes]);
  let paid = false;
  async function api(url, method = 'GET', body, expected = 200, id = 'member') {
    let status, data;
    await app({ url, method, headers: { 'content-type':'application/json', id, paid }, body }, {
      setHeader() {}, status(n){ status = n; return this; }, json(row){ data = row; }
    });
    assert.equal(status, expected, JSON.stringify(data).slice(0, 150));
    return data;
  }
  const write = (reflection, days = 0, status = 200) =>
    api('/api/entries', 'POST', { ...entry, day: day(days), reflection }, status);
  const initial = await api('/api/me');
  assert.equal(initial.journalLimit, 140);
  assert.equal(initial.entryRevisions, true);
  const expectedRevision = initial.history[0].revision;
  assert.match(expectedRevision,/^[a-f0-9]{64}$/);
  const change = { ...entry, day:day(0), expectedRevision, reflection:'Two devices' };
  const first = await api('/api/entries','POST',change);
  assert.notEqual(first.revision,expectedRevision);
  assert.deepEqual(await api('/api/entries','POST',change),first);
  assert.equal((await api('/api/entries','POST',{...change,reflection:'Stale'},409)).code,'entry_changed');
  assert.equal((await api('/api/entries','POST',{...change,expectedRevision:'new',reflection:'Stale'},409)).code,'entry_changed');
  await api('/api/entries','POST',{...change,expectedRevision:'bad'},400);
  await api('/api/entries','POST',{...change,expectedRevision:first.revision,reflection:'note 0'});
  assert.equal(initial.history.length, 30);
  assert.equal(initial.nextBefore, null);
  assert.equal(initial.lockedCount, 371);
  assert.equal(initial.history.at(-1).day, day(29));
  assert.deepEqual((await api('/api/me?before=' + day(29))).history, []);
  await write('back date', 30, 403);
  await write('future', -1, 400);
  await write('x'.repeat(141), 0, 400);
  const context = { moodIds: ['worried','tired'], ownFeeling: 'Homesick', translation: 'NIV',
    prayer: 'Lord, help me settle into this new home. Amen.', source: 'Your own words' };
  const details = { ...entry, day: day(0), context };
  const saved = await api('/api/entries','POST',details);
  assert.deepEqual(saved.context, context);
  assert.equal(saved.reflection, 'note 0');
  assert.deepEqual((await api('/api/me')).history[0].context, context);
  const otherHistory = await api('/api/me','GET',undefined,200,'outsider');
  assert.doesNotMatch(JSON.stringify(otherHistory), /Homesick|settle/);
  assert.equal((await api('/api/entries','POST',{...details, context:{...context, transcript:'test'}},400)).error,'Invalid reading details');
  const emoji = '👨‍👩‍👧‍👧'.repeat(140);
  assert.equal((await write(emoji)).reflection, emoji);
  assert.equal((await write('new note')).reflection, 'new note');
  await write('👨‍👩‍👧‍👧'.repeat(141), 0, 400);
  await api('/api/me', 'PUT', { profile: { name:'Ada',goal:3,showScore:false,personalise:true } });
  await api('/api/me', 'PUT', { profile: { translation: 'AMP' } });
  const preferences=(await api('/api/me')).profile;
  assert.deepEqual(preferences,{name:'Ada',goal:3,showScore:false,personalise:true,translation:'AMP'});
  assert.deepEqual((await api('/api/me','GET',undefined,200,'outsider')).profile,{});
  await api('/api/me','PUT',{profile:{personalise:'true'}},400);
  await api('/api/me','PUT',{profile:{training:true}},400);
  const data = await downloadJourney(api);
  assert.equal(data.history.length, 401);
  assert.equal(new Set(data.history.map(e => e.day)).size, 401);
  assert.equal(data.history.at(-1).day, day(400));
  assert.equal(data.profile.translation, 'AMP');
  assert.ok(data.history.every(row=>!Object.hasOwn(row,'revision')));
  // A legacy client editing the reflection must preserve the saved prayer.
  assert.deepEqual(data.history[0].context, context);
  assert.ok(!JSON.stringify(data).includes('never share'));
  paid = true;
  const pro = await api('/api/me');
  assert.equal(pro.journalLimit, 2000);
  assert.equal(pro.nextBefore, day(29));
  assert.equal(pro.lockedCount, 0);
  const further = await api('/api/me?before=' + day(365));
  assert.equal(further.history[0].day, day(366));
  const longNote = '🙂'.repeat(2000);
  assert.equal((await write(longNote)).reflection, longNote);
  await write('x'.repeat(2001), 0, 400);
  paid = false;
  assert.equal((await write('')).reflection, longNote);
  assert.equal((await write('would replace', 0, 409)).code, 'reflection_locked');
  const lockedRevision=(await api('/api/me')).history[0].revision;
  assert.equal((await api('/api/entries','POST',{...change,expectedRevision:lockedRevision},409)).code,'reflection_locked');
  assert.equal((await api('/api/me')).history[0].reflection, longNote);
  // A replacement reading from a legacy client must not inherit a stale prayer.
  const replaced = await api('/api/entries','POST',{ moodId:'grateful',ref:'Psalm 107:1',day:day(0) });
  assert.equal(replaced.context,null);
  assert.equal(replaced.reflection,longNote);
  await api('/api/entries', 'DELETE');
  assert.equal((await downloadJourney(api)).history.length, 0);
  await api('/api/entries','POST',change,409);
  const created=await api('/api/entries','POST',{...change,expectedRevision:'new'});
  assert.equal(created.reflection,'Two devices');
  assert.equal((await api('/api/entries','POST',{...change,expectedRevision:'new'})).revision,created.revision);
  const outsider = await api('/api/me', 'GET', undefined, 200, 'outsider');
  assert.equal(outsider.history[0].reflection, 'never share');
});
