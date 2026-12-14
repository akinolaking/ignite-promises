import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountListening } from './web/listen/index.mjs';
import { localMedia, moods } from './modules/recommendations/index.mjs';

// jsdom's resource loader is off. Tests inspect only local DOM and never
// contact an external provider or simulate plays against a real account.
const origin = 'https://player.example.test';
const track = localMedia(moods.find(item => item.trackId));
const wait = () => new Promise(resolve => setImmediate(resolve));

function open(t, screen='reading', pathname='/Promises.html') {
  const {window} = new JSDOM('<main><a class="song"><b>Still</b></a></main>', { url:origin + pathname });
  const app = window.document.querySelector('main');
  app.dataset.screen = screen;
  const link = app.querySelector('a.song');
  link.href = track.spotifyUrl;
  t.after(() => window.close());
  return {app,link,window};
}
function load(panel) {
  panel.open = true;
  panel.querySelector('button').click();
}

test('default is links only, even with an opt-in URL parameter or browser storage', t => {
  const {app,link,window} = open(t,'listen','/Promises.html?spotify=1');
  window.localStorage.setItem('spotify','enabled');
  assert.equal(mountListening(app),undefined);
  assert.equal(app.querySelector('button,iframe'),null);
  assert.equal(link.href,track.spotifyUrl);
});

test('no player for other origins, Console, Cockpit, Ignite Live or editorial screens', t => {
  for (const [screen,path,sites] of [
    ['listen','/Promises.html',['https://elsewhere.example.test']],
    ['reading','/Console.html',[origin]], ['reading','/Cockpit.html',[origin]],
    ['live','/Promises.html',[origin]], ['live-display','/',[origin]], ['studio','/',[origin]]
  ]) {
    const {app} = open(t,screen,path);
    assert.equal(mountListening(app,sites),undefined);
    assert.equal(app.querySelector('button,iframe'),null);
  }
});

test('approved personal screen waits for explicit load, never autoplays, and leaves the original link', async t => {
  const {app,link} = open(t);
  const stop = mountListening(app,[origin]);
  const panel = app.querySelector('details');
  assert.ok(panel);
  assert.equal(app.querySelector('iframe'),null);
  panel.open = true;
  await wait();
  assert.equal(app.querySelector('iframe'),null);
  assert.match(panel.textContent,/cookies/);
  panel.querySelector('button').click();
  const frame = app.querySelector('iframe');
  assert.equal(frame.src, 'https://open.spotify.com/embed/track/' + track.trackId);
  assert.equal(frame.referrerPolicy,'no-referrer');
  assert.ok(frame.allow.includes('encrypted-media'));
  assert.doesNotMatch(frame.outerHTML,/autoplay|microphone|camera|transcript/i);
  assert.equal(link.href,track.spotifyUrl);
  panel.querySelector('button').click();
  assert.equal(app.querySelector('iframe'),null);
  load(panel);
  stop();
  assert.equal(app.querySelector('button,iframe'),null);
  assert.ok(app.contains(link));
});

test('only canonical track links qualify, including dynamically resolved links', async t => {
  const {app,link} = open(t,'listen');
  link.href = localMedia(moods.find(item => !item.trackId)).spotifyUrl;
  const stop = mountListening(app,[origin]);
  assert.equal(app.querySelector('button'),null);
  for (const bad of [
    track.spotifyUrl + '?si=x',track.spotifyUrl + '#extra',track.spotifyUrl.slice(0,-1),
    track.spotifyUrl.replace('/track/','/playlist/'),track.spotifyUrl.replace('.com/','.com.example.test/')
  ]) {
    link.href = bad;
    await wait();
    assert.equal(app.querySelector('button'),null);
  }
  link.href=track.spotifyUrl;
  await wait();
  const panel = app.querySelector('details');
  load(panel);
  assert.equal(app.querySelectorAll('iframe').length,1);
  link.remove();
  await wait();
  assert.equal(app.querySelector('iframe'),null);
  stop();
});

test('one player at a time, close on collapse or screen change, graceful CSP refusal', async t => {
  const {app,link,window} = open(t);
  const more = window.document.createElement('details');
  more.open=true;
  const next=link.cloneNode(true);
  more.append(next);
  app.append(more);
  const stop = mountListening(app,[origin]);
  const [a,b]=app.querySelectorAll('.personal-player');
  load(a); load(b);
  assert.equal(a.querySelector('iframe'),null);
  assert.ok(b.querySelector('iframe'));
  more.open=false;
  await wait();
  assert.equal(app.querySelector('iframe'),null);
  load(a);
  window.document.dispatchEvent(Object.assign(new window.Event('securitypolicyviolation'), {
    blockedURI:'https://open.spotify.com',effectiveDirective:'frame-src'
  }));
  assert.equal(app.querySelector('iframe'),null);
  assert.match(a.textContent,/link above/);
  assert.ok(app.contains(link));
  load(a);
  app.dataset.screen='live';
  await wait();
  assert.equal(app.querySelector('button,iframe'),null);
  stop();
});
