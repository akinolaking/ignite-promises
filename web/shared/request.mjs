// Protected Vercel previews need their own same-origin SSO cookie to load
// /api/*. The server still requires a verified Clerk bearer for every
// private route. Keep cookies out of ordinary guest and provider requests.
export function apiCredentials(host = globalThis.location?.hostname ?? '') {
  return /^ignite-promises-[a-z0-9-]+-akinolakings-projects\.vercel\.app$/i.test(host)
    ? 'same-origin' : 'omit';
}

export async function getMedia(path, signal) {
  if (!/^\/api\/media\?id=[a-z0-9-]+$/.test(path)) throw new TypeError('Expected a reading ID');
  const res = await fetch(apiPath(path), {
    cache: 'no-store', credentials: apiCredentials(), redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(7000)])
  });
  if (!res.ok) throw new Error('Media unavailable');
  return res.json();
}

// Keep legacy local fixtures and old clients functional. Deployed web, staff
// workspaces and mobile all use the same public v1 routes. A URL from input
// cannot choose the host, supply a callback path or override the HTTP action.
export function apiPath(path,host=globalThis.location?.hostname || globalThis.window?.location?.hostname || '') {
  const route=/^\/api\/(config|me|entries|media|billing|account|partners|operations|cockpit|ministry|live)(\?[^\s#]*)?$/.exec(path);
  if(!route)throw new TypeError('Unknown request');
  const [,name,query='']=route;
  const v1='/v1/'+(name==='billing'?'billing/checkout':name)+query;
  if(['app.mypromises.xyz','console.mypromises.xyz','cockpit.mypromises.xyz','live.mypromises.xyz'].includes(host))
    return 'https://api.mypromises.xyz'+v1;
  if(['mypromises.xyz','ignite-promises-testing.vercel.app'].includes(host)||apiCredentials(host)==='same-origin')return v1;
  return path;
}

export function installForTesting(link,origin=window.location.origin){
  if(!link||origin!=='https://ignite-promises-testing.vercel.app')return;
  link.href='https://expo.dev/accounts/onenet-servers/projects/promises/builds/1e7db9fb-36d3-4f68-9310-1ce4ef0e9c3a';
  link.hidden=false;
}

export { bindCodeForm, destination, publishedSite } from './invite.mjs';
