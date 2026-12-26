const stages = new Set(['spotify.oauth', 'spotify.search', 'spotify.track', 'youversion.passage', 'youversion.bible']);

export async function request(stage, url, options) {
  if (!stages.has(stage)) throw new TypeError('Unknown media provider stage');
  const signal = AbortSignal.timeout(3000);
  // Zero indicates no HTTP response. Log neither the URL nor the exception,
  // which can contain credentials, provider bodies or catalogue identifiers.
  let status = 0;
  try {
    const res = await fetch(url, { ...options, signal, redirect: 'error' });
    if (Number.isInteger(res.status) && res.status >= 100 && res.status <= 599) status = res.status;
    if (res.ok) return await res.json();
  } catch (error) {
    if (signal.aborted || error?.name === 'TimeoutError') status = 'timeout';
  }
  console.warn(JSON.stringify({ event: 'media.request_failed', stage, status }));
  throw Object.assign(new Error('Provider unavailable'), { status });
}
