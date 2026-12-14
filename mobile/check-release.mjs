import { mobileConfig } from './release.mjs';

if (process.env.EAS_BUILD_PROFILE === 'production') {
  const config = mobileConfig({
    channel: process.env.EXPO_PUBLIC_BUILD_CHANNEL,
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    publishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
  });
  if (!config.production) {
    throw new Error('Production builds require the production channel, https://mypromises.xyz and a live Clerk publishable key for clerk.mypromises.xyz.');
  }
}
