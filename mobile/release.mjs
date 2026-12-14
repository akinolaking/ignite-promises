import { Buffer } from 'buffer';

const origin = 'https://mypromises.xyz';
const testOrigin = 'https://ignite-promises-testing.vercel.app';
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
  if (key?.startsWith('pk_live_') || /^https:\/\/(?:[a-z0-9-]+\.)*mypromises\.xyz\.?(?:[/:]|$)/i.test(base)) return {};
  if (channel === 'testing' && (base !== testOrigin || (key && !key.startsWith('pk_test_')))) return {};
  return { base, key, production: false };
}

export function webInvite(production, code) {
  return production && typeof code === 'string' && /^[A-Z0-9]{6}$/.test(code)
    ? invitePrefix + code : null;
}

// Never open a pasted URL directly. Only its code survives parsing.
// Custom links are just a shortcut to the join form, never an automatic join.
export function inviteCode(text, production) {
  if (typeof text !== 'string') return '';
  const prefixes = ['ignitepromises://live/'];
  if (production) prefixes.push(invitePrefix, 'https://app.mypromises.xyz/Promises.html#live=', 'https://live.mypromises.xyz/j/');
  else prefixes.push(testOrigin + '/Promises.html#live=');
  for (const prefix of prefixes) {
    if (text.startsWith(prefix)) {
      const code = text.slice(prefix.length);
      return /^[A-Z0-9]{6}$/i.test(code) ? code.toUpperCase() : '';
    }
  }
  return '';
}

export function sessionCode(text, production) {
  const value = text.trim();
  if (value.includes('://')) return inviteCode(value, production);
  const code = value.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{0,6}$/.test(code) ? code : '';
}

export function webRoom(base, code) {
  if (![origin,testOrigin].includes(base) || !/^[A-Z0-9]{6}$/.test(code)) return null;
  return base + '/Promises.html#live=' + code;
}

export function publicPage(base, path) {
  if (![origin,testOrigin].includes(base) || !/^\/(?:Console\.html|Promises\.html#partners|web\/operations-notices\.html#(?:terms|privacy|ai|providers))$/.test(path)) return null;
  return base + path;
}
