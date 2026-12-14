import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { journalUI } from './web/journal/index.mjs';

const row = { moodId:'worried', day:'2026-12-14', ref:'Psalm 46:1', reflection:'Private one' };
const previous = { moodId:'sad', day:'2026-04-20', ref:'Psalm 147:3', reflection:'Private two' };
const setup = (t, account, api, generateRecap) => {
  const dom = new JSDOM('<main></main>');
  t.after(() => dom.window.close());
  const app = dom.window.document.querySelector('main');
  let entries = [row];
  const button = (action, html, cls, value, attrs='') =>
    '<button data-act="' + action + '" data-value="' + value + '" ' + attrs + '>' + html + '</button>';
  const ui = journalUI({
    app, button, render: (page, html) => { app.innerHTML = html; }, api, generateRecap,
    bar: (title, back) => button(back, title), icon: () => '', week: () => '', nav: () => '',
    iso: () => '2026-12-14', esc: text => String(text).replaceAll('<','&lt;').replaceAll('>','&gt;'),
    account: () => account, entries: () => entries, setEntries: rows => { entries = rows; },
    match: id => ({label:id}), notice: message => assert.fail(message)
  });
  const input = (selector, value) => {
    const el = app.querySelector(selector);
    el.value = value;
    el.dispatchEvent(new dom.window.Event('input'));
  };
  return { app, ui, input };
};

test('free journal retains rejected text and hides edits for long entries after downgrade', t => {
  const {app,ui,input} = setup(t, {sync:true, adFree:false, lockedCount:4});
  ui.home();
  assert.match(app.textContent,/4 older entries saved/);
  assert.equal(app.querySelector('[data-act="journalRecap"]'),null);
  assert.match(ui.settings(),/Export my full journey/);
  ui.reflect({ ref:row.ref, label:'Worried' },row);
  const save = app.querySelector('[data-act="save"]');
  const family = '👨‍👩‍👧‍👧';
  input('#reflection',family.repeat(140));
  assert.equal(save.disabled,false);
  assert.equal(app.querySelector('#journal-count').textContent,'140 / 140');
  input('#reflection',family.repeat(141));
  assert.equal(save.disabled,true);
  assert.equal(app.querySelector('#reflection').value,family.repeat(141));
  const protectedText = '<img src=x>' + 'a'.repeat(140);
  ui.reflect({ref:row.ref,label:'Worried'},{ ...row,reflection:protectedText });
  assert.equal(app.querySelector('textarea,img,[data-act="save"]'),null);
  assert.equal(app.querySelector('.journal-text').textContent, protectedText);
});

test('Pro fetches older pages once, searches locally and passes only the mood counts into the model', async t => {
  const calls = [];
  const {app,ui,input} = setup(t, {sync:true,adFree:true,nextBefore:row.day}, async path => {
    calls.push(path);
    return { history:[previous],adFree:true,sync:true,nextBefore:null };
  }, async ({counts}) => {
    assert.deepEqual(counts, { worried:1,sad:1 });
    return 'Reflect <b>together</b>.';
  });
  ui.home();
  assert.equal(app.querySelectorAll('[data-act="read"]').length,1);
  await ui.actions.journalAll();
  assert.equal(app.querySelectorAll('[data-act="read"]').length,2);
  input('#journal-search','Private two');
  assert.equal(app.querySelectorAll('[data-act="read"]').length,1);
  assert.match(app.textContent,/Psalm 147:3/);
  await ui.actions.journalRecap('week');
  assert.match(app.textContent,/One day/);
  await ui.actions.journalRecap('year');
  assert.match(app.textContent,/2 days/);
  await ui.actions.journalSummary();
  assert.equal(app.querySelector('[data-recap-result]').textContent,'Reflect <b>together</b>.');
  assert.equal(app.querySelector('[data-recap-result] b'), null);
  assert.deepEqual(calls, ['/api/me?before=' + row.day]);
});

test('prior-year recap shows exact calendar boundaries and fetches all required pages before summary', async t=>{
  const older={day:'2025-12-31',moodId:'worried',ref:'Psalm 46:1',reflection:'Never pass this to AI'};
  const calls=[];
  const {app,ui}=setup(t,{sync:true,adFree:true,nextBefore:row.day},async path=>{
    calls.push(path);
    if (calls.length===1) return {sync:true,adFree:true,history:[previous],nextBefore:previous.day};
    return {sync:true,adFree:true,history:[older],nextBefore:null};
  },async ({counts})=>{
    assert.deepEqual(counts,{worried:1});
    return '';
  });
  ui.home();
  await ui.actions.journalRecap('week');
  await ui.actions.journalRecap('previousYear');
  assert.match(app.textContent,/1 Jan 2025 – 31 Dec 2025/);
  assert.match(app.textContent,/One day/);
  assert.doesNotMatch(app.textContent,/Never pass this/);
  await ui.actions.journalSummary();
  assert.match(app.textContent,/check-in totals are still here/);
  assert.deepEqual(calls,['/api/me?before='+row.day,'/api/me?before='+previous.day]);
});
