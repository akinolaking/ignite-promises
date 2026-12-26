import { mobileConfig } from './release.mjs';

const profile = process.env.EAS_BUILD_PROFILE;
const channel = process.env.EXPO_PUBLIC_BUILD_CHANNEL;
const config = mobileConfig({
  channel,
  apiUrl: process.env.EXPO_PUBLIC_API_URL,
  publishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
});
if (['production','release-apk','elevation-release-apk'].includes(profile) && !config.production) {
  throw new Error('Production builds require the production channel, https://api.mypromises.xyz and a live Clerk publishable key for clerk.mypromises.xyz.');
}
if (['device','elevation-device','elevation-relay-device'].includes(profile) && (channel !== 'testing' || !config.key?.startsWith('pk_test_') || !config.base)) {
  throw new Error('Signed internal builds require the test API and a Clerk test publishable key from the Expo preview environment.');
}

// A candidate must never activate an unapproved set of features against live
// identity/storage. Production needs explicit authorization after hosted acceptance.
const elevationFlags = [
  'DASHBOARD_V2','PROFILE_SYNC_V2','PROFILE_COUNTRY_V2','NOTIFICATIONS_V2',
  'SCRIPTURE_V2','GATHERINGS_V2','QUIET_TIME_V2','PRAYER_JOURNEY_V2','RHYTHMS_V2','JOURNEY_INSIGHTS_V2','SPIRITUAL_SYNC_V2'
];
if (['production','release-apk','elevation-release-apk'].includes(profile) &&
    (elevationFlags.some(name => process.env['EXPO_PUBLIC_PROMISES_'+name] === 'true') || process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME==='true') &&
    process.env.PROMISES_ELEVATION_RELEASE_APPROVED !== 'true') {
  throw new Error('Elevation flags require explicit production release approval. Test the elevation-device candidate first.');
}
if (['elevation-device','elevation-relay-device'].includes(profile) && !elevationFlags.every(name => process.env['EXPO_PUBLIC_PROMISES_'+name] === 'true')) {
  throw new Error('The elevation acceptance build must enable every non-AI feature flag.');
}

if (profile==='elevation-relay-device' && process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME!=='true') {
  throw new Error('Vercel relay acceptance build requires explicit isolated reconnect flag.');
}

if (profile==='elevation-release-apk' && (!elevationFlags.every(name=>process.env['EXPO_PUBLIC_PROMISES_'+name]==='true') ||
    process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME!=='true' ||
    process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_PRODUCTION!=='true' ||
    process.env.PROMISES_ELEVATION_RELEASE_APPROVED!=='true')) {
  throw new Error('The production elevation APK requires all approved non-AI flags and the explicitly authorized production relay.');
}
