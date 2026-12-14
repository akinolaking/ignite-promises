import { request } from './request.mjs';

export async function passage(usfm) {
  const key = process.env.YVP_APP_KEY;
  if (process.env.VERCEL && process.env.YVP_COMMERCIAL_APPROVED !== 'true') return 'missing_config';
  if (!key) return 'missing_config';
  const payload = await request('youversion.passage', 'https://api.youversion.com/v1/bibles/206/passages/' + encodeURIComponent(usfm) + '?format=text', {
    headers: { 'x-yvp-app-key': key }
  });
  if (payload.id !== usfm || typeof payload.content !== 'string' || !payload.content.trim()) return null;
  return {
    verse: payload.content, version: 'WEBUS',
    attribution: 'World English Bible, American English Edition · Public Domain · YouVersion'
  };
}
