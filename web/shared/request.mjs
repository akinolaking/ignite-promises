// Protected Vercel previews need their own same-origin SSO cookie to load
// /api/*. The server still requires a verified Clerk bearer for every
// private route. Keep cookies out of ordinary guest and provider requests.
export function apiCredentials(host = globalThis.location?.hostname ?? '') {
  return /^ignite-promises-[a-z0-9-]+-akinolakings-projects\.vercel\.app$/i.test(host)
    ? 'same-origin' : 'omit';
}

export async function getMedia(path, signal) {
  if (!/^\/api\/media\?id=[a-z0-9-]+$/.test(path)) throw new TypeError('Expected a reading ID');
  const res = await fetch(path, {
    cache: 'no-store', credentials: apiCredentials(), redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(7000)])
  });
  if (!res.ok) throw new Error('Media unavailable');
  return res.json();
}
