// Protected Vercel previews need their own same-origin SSO cookie to load
// /api/*. The server still requires a verified Clerk bearer for every
// private route. Keep cookies out of ordinary guest and provider requests.
export function apiCredentials(host = globalThis.location?.hostname ?? '') {
  return /^ignite-promises-[a-z0-9-]+-akinolakings-projects\.vercel\.app$/i.test(host)
    ? 'same-origin' : 'omit';
}
