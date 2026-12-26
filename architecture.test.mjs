import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix as path } from 'node:path';
import test from 'node:test';
import { assets } from './web/assets.mjs';

const root = new URL('./', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const files = (dir, recursive = true) => readdirSync(new URL(dir + '/', root), { recursive, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(import.meta.dirname, path.join(entry.parentPath, entry.name)));
const code = file => /\.[cm]?[jt]sx?$/.test(file) && !file.includes('.test.');
const domains = ['identity', 'journey', 'live', 'media', 'billing', 'partners', 'operations', 'today','notifications','faith','feedback','prayerboard'];
const shared = ['recommendations', 'checkin', 'cards', 'journey', 'live'].map(name => `modules/${name}/index.mjs`);
const serverShared=['modules/today/index.mjs','modules/scripture/index.mjs','modules/scripture/gathering.mjs'];
const server = domains.map(name => `server/modules/${name}/index.mjs`);
const browser = ['identity', 'live', 'voice', 'billing', 'journal', 'listen', 'welcome', 'partners'].map(name => `web/${name}/index.mjs`);
browser.push('web/prayer.mjs','web/operations.mjs','web/operations-ministry.mjs','web/operations-cockpit.mjs');
const http = 'server/shared/http.mjs';
const errors = 'server/shared/errors.mjs';
const database = 'server/shared/database.mjs';
const driver = 'db/scoped-neon.mjs';
const entries = ['api/index.mjs', 'server/app.mjs', http, errors, database, driver, ...server, ...shared, ...serverShared, ...browser];
const client = ['app.mjs', 'engine.mjs', 'sw.js', ...files('modules'), ...files('web'),
  ...files('mobile/webu'), ...files('mobile', false).filter(file => !['mobile/metro.config.js', 'mobile/check-release.mjs'].includes(file))
].filter(code);
const sources = new Set([...client, ...files('api').filter(code), ...files('server').filter(code), driver]);

// Match the project's static imports, re-exports, literal dynamic imports, Metro requires and worker URLs.
function dependencies(file) {
  const source = read(file);
  const refs = /\b(?:from|import|(?:import|require)\s*\()\s*['"`]([^'"`]+)['"`]|new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g;
  assert.doesNotMatch(source, /\b(?:import|require)\s*\((?!\s*['"])/, `Use a literal dependency in ${file}`);
  const result = [];
  for (const [, spec, worker] of source.matchAll(refs)) {
    const name = spec ?? worker;
    if (!name.startsWith('.') && !name.startsWith('/')) {
      if (name.startsWith('@neondatabase/')) assert.equal(file, database, `Neon import in ${file}`);
      if (name.startsWith('@clerk/backend')) assert.ok(file.startsWith('server/modules/identity/providers/'), file);
      if (client.includes(file)) assert.doesNotMatch(name, /^(?:node:|file:|pg$|postgres$|@prisma\/)/, file);
      continue;
    }
    let target = path.normalize(name.startsWith('/') ? name.slice(1) : path.join(path.dirname(file), name));
    if (!path.extname(target) && file.startsWith('mobile/')) target += '.js';
    if (file === 'mobile/Soundtrack.js' && /^mobile\/music\/[0-9]\d?\.m4a$/.test(target)) {
      assert.ok(existsSync(new URL(target,root)), `Missing bundled track: ${target}`);
      continue;
    }
    if (file === 'mobile/artworkAssets.js' && /^mobile\/assets\/promises-artwork\/[a-z0-9-]+\.png$/.test(target)) {
      assert.ok(existsSync(new URL(target,root)), `Missing bundled artwork: ${target}`);
      assert.equal(readFileSync(new URL(target,root)).subarray(0,8).toString('hex'),'89504e470d0a1a0a',target);
      continue;
    }
    assert.ok(sources.has(target), `Unresolved or untracked dependency: ${file} → ${target}`);
    result.push(target);
  }
  return new Set(result);
}

function allowed(file, target) {
  if (file === 'api/index.mjs') return target === 'server/app.mjs';
  if (file === 'server/app.mjs') return [...server, http, database].includes(target);
  if (file === database) return [driver, errors].includes(target);
  if (file === 'server/modules/identity/providers/clerk.mjs' && target === 'server/shared/transport.mjs') return true;
  // Exact production identity policy is shared only with the live relay signing adapter and deployment probes.
  if (file === 'server/modules/live/relay.mjs' && target === 'server/shared/production-binding.mjs') return true;
  if (file === http) return target === errors || target === 'server/shared/transport.mjs';
  if (file === errors || file === driver) return false;
  if (file.startsWith('server/modules/')) {
    const dir = file.split('/').slice(0, 3).join('/') + '/';
    if (target === http) return file === dir + 'routes.mjs';
    if (file.startsWith(dir + 'providers/') && target.startsWith(dir + 'providers/')) return true;
    return target === errors || (file === dir + 'index.mjs' && ([...shared,...serverShared].includes(target) || target.startsWith(dir)));
  }
  if (shared.includes(target)) return true;
  if (file.startsWith('mobile/') && ['modules/scripture/index.mjs','modules/scripture/webu/index.mjs','modules/scripture/gathering.mjs','modules/scripture/editions.mjs'].includes(target)) return true;
  if (file.startsWith('modules/')) return target.startsWith(file.split('/').slice(0, 2).join('/') + '/');
  if (file.startsWith('mobile/')) return target.startsWith('mobile/');
  if (file === 'sw.js') return target === 'web/assets.mjs';
  if (file === 'app.mjs') return [...browser, 'web/shared/request.mjs', 'engine.mjs'].includes(target);
  if (file==='web/operations-cockpit.mjs' && target==='web/identity/index.mjs') return true;
  if (file.startsWith('web/')) {
    return target === 'web/shared/request.mjs' || target.startsWith(file.split('/').slice(0, 2).join('/') + '/');
  }
  return false;
}

test('one API composes independent server modules and one database adapter', () => {
  assert.deepEqual(files('api'), ['api/index.mjs']);
  for (const file of entries) assert.ok(sources.has(file), `Missing ${file}`);
  assert.deepEqual([...dependencies('api/index.mjs')], ['server/app.mjs']);
  const wired = dependencies('server/app.mjs');
  for (const entry of [...server, database]) assert.ok(wired.has(entry), `Unwired ${entry}`);
  assert.ok(dependencies(database).has(driver));
});

test('imports stay inside each module or use an approved public entry point', () => {
  for (const file of sources) {
    for (const target of dependencies(file)) {
      assert.ok(allowed(file, target), `Forbidden dependency: ${file} → ${target}`);
    }
  }
});

test('HTTP handlers leave provider calls and storage to services and repositories', () => {
  for (const name of domains) {
    const dir = `server/modules/${name}/`;
    const routes = dir + 'routes.mjs';
    const service = dir + 'service.mjs';
    const wired = dependencies(dir + 'index.mjs');
    const parts = [routes, service];
    if (['journey', 'live','notifications','faith','feedback','prayerboard'].includes(name)) parts.push(dir + 'repository.mjs');
    for (const file of parts) assert.ok(wired.has(file), `Unwired ${file}`);
    assert.doesNotMatch(read(routes), /\b(?:fetch|createClerkClient|database|neon)\s*\(|\bprocess\.env/, routes);
    for (const file of sources) {
      if (file.startsWith(dir) && file !== dir + 'repository.mjs') {
        assert.doesNotMatch(read(file), /\b(?:select|insert into|update|delete from)\s+[\s\S]{0,90}\bpromises_\w+|\bsql\s*`/i, file);
      }
    }
  }
});

test('only public browser assets ship and no client includes server credentials', () => {
  assert.equal(JSON.parse(read('vercel.json')).outputDirectory, 'public');
  assert.deepEqual([...dependencies('sw.js')], ['web/assets.mjs']);
  const shell = new Set(assets);
  for (const file of ['Promises.html', 'app.mjs', 'engine.mjs', 'sw.js', 'web/assets.mjs', ...browser, ...shared]) {
    assert.ok(shell.has(file), `Missing browser asset: ${file}`);
  }
  for (const file of shell) {
    assert.match(file, /^(?:(?:web|modules)\/[\w/-]+\.mjs|web\/operations-notices\.html|(?:app|engine)\.mjs|sw\.js|manifest\.json|[\w-]+\.(?:html|png|css|svg))$/);
    assert.equal(path.normalize(file), file);
    assert.ok(existsSync(new URL(file, root)), `Missing asset: ${file}`);
    if (code(file)) {
      for (const target of dependencies(file)) assert.ok(shell.has(target), `Missing static dependency: ${target}`);
    }
  }
  for (const file of new Set([...client, ...shell])) {
    if (!file.endsWith('.png')) {
      // Do not echo a suspected credential in CI output.
      const privateKey = /DATABASE_URL|CLERK_SECRET_KEY|SPOTIFY_CLIENT_SECRET|YVP_APP_KEY|STRIPE_SECRET_KEY|PAYSTACK_SECRET_KEY|\bsk_(?:live|test)_\w+|postgres(?:ql)?:\/\//i;
      assert.ok(!privateKey.test(read(file)), `Potential server credential in ${file}`);
    }
  }
});

test('offline worker caches the public shell and bypasses account and API requests', async t => {
  const scope = 'https://mypromises.xyz/';
  const handlers = {}, cached = new Set();
  const worker = { registration: { scope }, addEventListener(name, handler) { handlers[name] = handler; }, skipWaiting() {} };
  const caches = { async open() { return { put(url) { cached.add(url); } }; } };
  for (const [key, value] of Object.entries({ self: worker, caches })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key]; });
  }
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.credentials, 'omit');
    return new Response('static');
  });
  await import('./sw.js');
  let installed;
  handlers.install({ waitUntil(promise) { installed = promise; } });
  await installed;
  assert.deepEqual(cached, new Set(assets.filter(file => file !== 'sw.js' && file !== 'web/operations-notices.html').map(file => scope + file)));
  for (const request of [
    new Request(scope + 'web/operations-notices.html'), new Request(scope + 'v1/me'), new Request(scope + 'api/me'), new Request(scope + 'api/live?code=ABC123'),
    new Request(scope + 'app.mjs?x=1'), new Request(scope + 'app.mjs', { headers: { Authorization: 'Bearer fixture' } })
  ]) {
    handlers.fetch({ request, respondWith() { assert.fail('Sensitive request reached the static cache'); } });
  }
});
