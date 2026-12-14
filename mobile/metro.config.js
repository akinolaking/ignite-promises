const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
// Parent contains the same local catalogue and compact classifier as web.
config.watchFolders = [...new Set([...(config.watchFolders || []), path.resolve(__dirname, '..')])];
if (!config.resolver.sourceExts.includes('mjs')) config.resolver.sourceExts.push('mjs');
module.exports = config;
