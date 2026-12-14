import { Buffer } from 'buffer';

const origin = 'https://mypromises.xyz';
const invitePrefix = origin + '/Promises.html#live=';
const liveKey = 'pk_live_' + Buffer.from('clerk.mypromises.xyz$').toString('base64');

// The EAS hook checks the build environment. Repeat the check at runtime
// so a misconfigured bundle cannot forward a Clerk session to another API.
export function mobileConfig({ channel, apiUrl, publishableKey }) {
  const base = apiUrl?.trim().replace(/\/+$/, '');
  const key = publishableKey?.trim();
  if (channel === 'production') {
    return base === origin && key === liveKey ? { base, key, production: true } : {};
  }
  if (key?.startsWith('pk_live_') || /^https:\/\/(?:www\.)?mypromises\.xyz\.?(?:[/:]|$)/i.test(base)) return {};
  return { base, key, production: false };
}

export function webInvite(production, code) {
  return production && typeof code === 'string' && /^[A-Z0-9]{6}$/.test(code)
    ? invitePrefix + code : null;
}

export function sessionCode(text, production) {
  const value = text.trim();
  if (value.startsWith(invitePrefix)) {
    const code = value.slice(invitePrefix.length);
    return webInvite(production, code) ? code : '';
  }
  if (value.includes('://')) return '';
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
