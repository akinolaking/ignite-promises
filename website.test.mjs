import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { destination, mountInvite } from './web/invite.mjs';
import { bindCodeForm } from './web/shared/request.mjs';

const site = 'https://mypromises.xyz';
const live = 'https://live.mypromises.xyz';
const app = 'https://app.mypromises.xyz';

test('the website separates Open app, Start a check-in, account and host links',async t=>{
  const { window } = new JSDOM(readFileSync('Website.html','utf8'), {url:site});
  globalThis.document = window.document;
  globalThis.window = window;
  t.after(()=>{ window.close(); delete globalThis.window; delete globalThis.document; });
  await import('./web/website.mjs');
  const find = selector => window.document.querySelector(selector);
  assert.match(window.document.body.textContent, /Guest reflections last for this session.*before reloading, closing the app or signing in/);
  assert.equal(find('.open').href, app+'/');
  assert.equal(find('.intro .button').href, app+'/#check-in');
  assert.equal(find('.join-shortcut').hash, '#live');
  assert.equal(find('.pro .button').href, app+'/Auth.html');
  assert.equal(find('#live .text-link').href, 'https://console.mypromises.xyz/');
  for (const link of window.document.querySelectorAll('.sections a')) {
    assert.ok(find(link.hash));
  }
  const phoneMenu = find('.phone-menu');
  const mobileLinks = [...phoneMenu.querySelectorAll('a')];
  assert.deepEqual(mobileLinks.map(link => link.hash), [...window.document.querySelectorAll('.sections a')].map(link => link.hash));
  phoneMenu.open = true;
  mobileLinks[0].focus();
  mobileLinks[0].dispatchEvent(new window.KeyboardEvent('keydown', {key:'Escape', bubbles:true, cancelable:true}));
  assert.equal(phoneMenu.open, false);
  assert.equal(window.document.activeElement, phoneMenu.querySelector('summary'));
  phoneMenu.open = true;
  mobileLinks[1].click();
  assert.equal(phoneMenu.open, false);
  assert.equal(window.document.activeElement, find('#live'));
  const initial = find('blockquote').textContent;
  find('[data-feeling=grateful]').click();
  assert.notEqual(find('blockquote').textContent, initial);
  assert.equal(find('[aria-pressed=true]').dataset.feeling, 'grateful');
  assert.equal(window.localStorage.length, 0);
});

test('a broken or edited invitation cannot retain a stale native link or leak its query',()=>{
  const page = new JSDOM(readFileSync('Invite.html','utf8')).window.document;
  let url;
  mountInvite(page, {origin:live, pathname:'/j/AbC123', search:'?token=no', assign:value=>url=value});
  const input=page.querySelector('#code'), launch=page.querySelector('#app'), form=page.querySelector('form');
  assert.equal(input.value, 'ABC123');
  assert.equal(url,undefined);
  assert.equal(launch.href,'ignitepromises://live/ABC123');
  const edit=value=>{
    input.value=value;
    input.dispatchEvent(new page.defaultView.Event('input'));
  };
  assert.equal(page.querySelector('#exit').href, site+'/#live');
  edit('ab');
  assert.equal(launch.hidden,true);
  assert.equal(launch.hasAttribute('href'),false);
  assert.equal(input.getAttribute('aria-invalid'),'false');
  edit('ABC123?owner=1');
  form.requestSubmit();
  assert.equal(url,undefined);
  assert.equal(input.getAttribute('aria-invalid'),'true');
  assert.equal(page.activeElement,input);
  edit(' eFg-678 ');
  assert.equal(input.getAttribute('aria-invalid'),'false');
  assert.equal(launch.href,'ignitepromises://live/EFG678');
  form.requestSubmit();
  assert.equal(url,app+'/Promises.html#live=EFG678');
});

test('manual code submission opens the choice of browser or app without auto-joining',()=>{
  const page = new JSDOM(readFileSync('Website.html','utf8')).window.document;
  const form=page.querySelector('#join');
  let url;
  bindCodeForm({form, location:{origin:site,assign:value=>url=value},message:page.querySelector('#code-help'),target:'invite'});
  const input=form.querySelector('#code');
  for(const invalid of ['ABC1234','AB-123','ABC12ß','ABC123#owner','https://example.com/j/ABC123']){
    input.value=invalid;
    form.requestSubmit();
    assert.equal(url,undefined);
  }
  input.value='abc 123';
  form.requestSubmit();
  assert.equal(url,live+'/j/ABC123');
  assert.equal(destination({origin:'https://preview.example'},'ABC123').invite,'/j/ABC123');
});
