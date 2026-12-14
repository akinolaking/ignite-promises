// EAS resolves this before prebuild. Never register a test binary for members' links.
module.exports = ({config}) => {
  const channel = process.env.EXPO_PUBLIC_BUILD_CHANNEL;
  const host = channel === 'production' ? 'live.mypromises.xyz' :
    channel === 'testing' ? 'ignite-promises-testing.vercel.app' : null;
  if (!host) return config;
  return {
    ...config,
    ios: {...config.ios, associatedDomains: ['applinks:' + host]},
    android: {...config.android, intentFilters: [{
      action: 'VIEW', autoVerify: true, category: ['BROWSABLE','DEFAULT'],
      data: [{scheme: 'https', host, pathPrefix: '/j/'}],
    }]},
  };
};
