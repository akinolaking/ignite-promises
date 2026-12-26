// EAS resolves this before prebuild. Never register a test binary for members' links.
module.exports = ({config}) => {
  const channel = process.env.EXPO_PUBLIC_BUILD_CHANNEL;
  const refinement=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
  const artwork=refinement&&process.env.EXPO_PUBLIC_PROMISES_ARTWORK_V5==='true';
  const host = channel === 'production' ? 'live.mypromises.xyz' :
    channel === 'testing' ? 'ignite-promises-testing.vercel.app' : null;
  if (!host) return config;
  return {
    ...config,
    extra:{...config.extra,...(channel==='production'?{
      EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID:'27105491188-jcine0v0ftsbc5cbbfaaplif0a945sn9.apps.googleusercontent.com'
    }:{})},
    ios: {...config.ios, associatedDomains: ['applinks:' + host]},
    android: {...config.android, ...(artwork?{versionCode:25}:refinement?{versionCode:24}:{}), intentFilters: [{
      action: 'VIEW', autoVerify: true, category: ['BROWSABLE','DEFAULT'],
      data: [{scheme: 'https', host, pathPrefix: '/j/'}],
    }]},
  };
};
