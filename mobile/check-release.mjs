import { mobileConfig } from './release.mjs';

const profile = process.env.EAS_BUILD_PROFILE;
const channel = process.env.EXPO_PUBLIC_BUILD_CHANNEL;
const config = mobileConfig({
  channel,
  apiUrl: process.env.EXPO_PUBLIC_API_URL,
  publishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
});
if (['production','release-apk'].includes(profile) && !config.production) {
  throw new Error('Production builds require the production channel, https://api.mypromises.xyz and a live Clerk publishable key for clerk.mypromises.xyz.');
}
if (profile === 'device' && (channel !== 'testing' || !config.key?.startsWith('pk_test_') || !config.base)) {
  throw new Error('Signed internal builds require the test API and a Clerk test publishable key from the Expo preview environment.');
}
