import { Buffer } from 'buffer';

const origin = 'https://api.mypromises.xyz';
const testOrigin = 'https://ignite-promises-testing.vercel.app';
const invitePrefix = 'https://live.mypromises.xyz/j/';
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
  if (production) prefixes.push(invitePrefix, 'https://mypromises.xyz/Promises.html#live=', 'https://app.mypromises.xyz/Promises.html#live=');
  else prefixes.push(testOrigin + '/Promises.html#live=',testOrigin+'/j/');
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

export function sessionInvite(base, code) {
  if (![origin,testOrigin].includes(base) || !/^[A-Z0-9]{6}$/.test(code)) return null;
  return base === origin ? webInvite(true,code) : testOrigin + '/j/' + code;
}

// Explicit browser listening must bypass an installed app's verified /j/ link.
export function webRoom(base, code) {
  if(!sessionInvite(base, code))return null;
  return (base===origin?'https://app.mypromises.xyz':testOrigin)+'/Promises.html#live='+code;
}

export function publicPage(base, path) {
  if (![origin,testOrigin].includes(base) || !/^\/(?:Console\.html|Promises\.html#partners|web\/operations-notices\.html#(?:terms|privacy|ai|providers))$/.test(path)) return null;
  if(base === testOrigin) return base + path;
  if(path === '/Console.html') return 'https://console.mypromises.xyz/';
  return 'https://app.mypromises.xyz' + path;
}

// Validate the operation in Account before mapping it to the public wire path.
// Query strings remain byte-for-byte identical for pagination and room links.
export function versionedRequest(path) {
  const matched=typeof path==='string'&&/^\/api\/(config|me|entries|spiritualState|live|media|partners|prayerShares|operations|ministry|reviews|cockpit|account|billing|today|faith|notifications|feedback|prayerBoard)(\?[^#\s]*)?$/.exec(path);
  if(!matched)throw new Error('Unknown account endpoint.');
  const [,endpoint,query='']=matched;
  return '/v1/'+(endpoint==='billing'?'billing/checkout':endpoint)+query;
}

