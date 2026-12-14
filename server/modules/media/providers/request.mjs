export async function request(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(3000), redirect: 'error' });
  if (!res.ok) throw new Error('Provider unavailable');
  return res.json();
}
