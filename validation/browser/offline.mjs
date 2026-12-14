// Exercise Chromium's real service worker and offline mode. The loopback
// server serves the built shell and keeps every account fixture synthetic.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { assets } from '../../web/assets.mjs';

const folder = 'validation/browser/results';
const mime = { mjs:'text/javascript', js:'text/javascript', html:'text/html; charset=utf-8',
  css:'text/css', svg:'image/svg+xml', json:'application/json', png:'image/png' };
const sentinel = 'Synthetic account response outside the offline shell';
const recoveredRevision = 'synthetic shell revision after reconnection';
let appStatus = 200;
let appPrivate = false;
let appRevision = '';
const server = createServer(async (req, res) => {
  const { pathname, search } = new URL(req.url, 'http://localhost');
  const file = pathname.slice(1);
  const respond = (status, body, type = 'text/plain', policy = 'no-store') =>
    res.writeHead(status, { 'Content-Type':type, 'Cache-Control':policy }).end(body);
  try {
    if (pathname === '/api/config') return respond(200, '{}', mime.json);
    if (pathname === '/api/me') return respond(401, JSON.stringify({ error:sentinel }), mime.json);
    if (search || req.headers.authorization || req.headers.range) return respond(200, sentinel);
    if (!assets.includes(file)) return respond(404, '');
    if (file === 'Promises.html') {
      if (appStatus !== 200) return respond(appStatus, 'Synthetic website status');
      if (appPrivate) return respond(200, sentinel, mime.html, 'private, no-store');
    }
    const asset = await readFile('public/' + file);
    const body = file === 'Promises.html' && appRevision
      ? Buffer.concat([asset, Buffer.from('\n<!-- ' + appRevision + ' -->')])
      : asset;
    return respond(200, body, mime[file.split('.').at(-1)], 'public, max-age=0, must-revalidate');
  } catch {
    if (!res.headersSent) respond(500, '');
    else res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const report = {};
let browser;
try {
  const executablePath = process.env.PROMISES_BROWSER_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
  const context = await browser.newContext({ viewport:{ width:390, height:844 }, reducedMotion:'reduce' });
  await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  const page = await context.newPage();
  const app = page.locator('#app');
  const emptyJourney = page.getByText('Save a Promise to see it here.', { exact:true });

  await page.goto(origin + '/Promises.html');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  assert.equal(await app.getAttribute('data-screen'), 'today');
  const cachedUrls = () => page.evaluate(async () => {
    const names = await caches.keys();
    return (await Promise.all(names.map(async name => (await (await caches.open(name)).keys())
      .map(request => new URL(request.url).pathname.slice(1))))).flat().sort();
  });
  const allowed = assets.filter(file => file !== 'sw.js' && file !== 'web/operations-notices.html').sort();
  assert.deepEqual(await cachedUrls(), allowed);
  report.staticAssets = allowed.length;

  const requests = [
    { path:'/api/me' },
    { path:'/web/operations-notices.html' },
    { path:'/app.mjs?session=synthetic' },
    { path:'/app.mjs', headers:{ Authorization:'Bearer synthetic-fixture' } },
    { path:'/app.mjs', headers:{ Range:'bytes=0-7' } },
  ];
  const probe = checks => page.evaluate(async items => Promise.all(items.map(async item => {
    try {
      const response = await fetch(item.path, { headers:item.headers, cache:'no-store' });
      return { status:response.status, text:await response.text() };
    } catch {
      return null;
    }
  })), checks);
  const online = await probe(requests);
  assert.equal(online[0].status, 401);
  assert.equal(online[1].status, 200);
  for (const response of [online[0], ...online.slice(2)]) assert.match(response.text, /Synthetic account response/);

  appPrivate = true;
  assert.equal((await probe([{ path:'/Promises.html' }]))[0].text, sentinel);
  appPrivate = false;
  assert.equal(await page.evaluate(async text => (await (await caches.match('/Promises.html')).text()).includes(text), sentinel), false);
  assert.deepEqual(await cachedUrls(), allowed);
  report.privateResponseExcluded = true;

  appStatus = 503;
  const degraded = await page.goto(origin + '/Promises.html');
  assert.equal(degraded.status(), 200, 'An installed shell should recover from a temporary server failure');
  await app.locator('[data-act="check"]').waitFor();
  report.warmShellOnTemporaryFailure = true;

  appStatus = 403;
  assert.equal((await page.goto(origin + '/Promises.html')).status(), 403,
    'The offline cache cannot mask an explicit access denial');
  report.accessDenialPreserved = true;
  appStatus = 200;
  await page.goto(origin + '/Promises.html');

  await context.setOffline(true);
  await page.reload();
  await app.locator('[data-act="check"]').click();
  await app.locator('[data-act="manual"][data-value="worried"]').click();
  await app.locator('[data-act="show"]').click();
  await app.locator('[data-act="save"]').waitFor();
  assert.match(await app.textContent(), /Psalm 46:1/);
  await app.locator('[data-act="save"]').click();
  await app.locator('[data-act="read"]').waitFor();
  assert.match(await app.textContent(), /Psalm 46:1/);
  assert.deepEqual(await probe(requests), requests.map(() => null));
  report.uncachedRequestsOffline = requests.length;
  report.offlineGuestCheckIn = true;

  appRevision = recoveredRevision;
  await context.setOffline(false);
  await page.reload();
  await page.waitForFunction(async marker => (await (await caches.match('/Promises.html')).text()).includes(marker), recoveredRevision);
  await page.getByRole('navigation', { name:'Main' }).getByRole('button', { name:'Journey', exact:true }).click();
  await emptyJourney.waitFor();
  assert.equal((await probe([{ path:'/api/me' }]))[0].status, 401);
  assert.deepEqual(await cachedUrls(), allowed);
  report.publicShellRevalidatedOnReconnect = true;
  report.reconnectedWithEmptyGuestJourney = true;
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  server.close();
  await mkdir(folder, { recursive:true });
  await writeFile(folder + '/offline.json', JSON.stringify(report, null, 2));
}
