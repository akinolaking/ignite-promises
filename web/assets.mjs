// Exact browser files, shared by the build and the offline worker.
// Database code, server modules and training data never enter this list.
export const assets = Object.freeze([
  'Promises.html', 'Auth.html', 'Landing.html', 'promises.css', 'manifest.json',
  'brand.svg', 'sw.js', 'app.mjs', 'engine.mjs', 'web/assets.mjs',
  'web/identity/index.mjs', 'web/voice/index.mjs', 'web/voice/speech-worker.mjs',
  'web/live/index.mjs', 'web/shared/request.mjs',
  'modules/checkin/index.mjs', 'modules/checkin/matching.mjs',
  'modules/checkin/faith-head.mjs', 'modules/checkin/semantic-head.mjs',
  'modules/recommendations/index.mjs', 'modules/recommendations/catalogue.mjs',
  'modules/recommendations/alternatives.mjs', 'modules/recommendations/pairings.mjs',
  'modules/recommendations/service.mjs', 'modules/cards/index.mjs',
  'modules/cards/artwork.mjs', 'modules/journey/index.mjs', 'modules/journey/service.mjs'
]);
