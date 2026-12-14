import { createIdentity } from './modules/identity/index.mjs';
import { createJourney } from './modules/journey/index.mjs';
import { liveHandler } from './modules/live/index.mjs';
import { createMedia } from './modules/media/index.mjs';
import { database, configured } from './shared/database.mjs';
import { router } from './shared/http.mjs';

// Composition root. A verified principal crosses module boundaries, never
// a Clerk client, a database connection owned by another module, or a token.
export function createApp({ connect = database, hasDatabase = configured, clerk, providers } = {}) {
  const identity = createIdentity(clerk);
  const journey = createJourney({ connect, hasDatabase, authenticate: identity.authenticate });
  const live = liveHandler({ connect, authenticate: req => identity.authenticate(req.headers) });
  const media = createMedia(providers);
  return router([identity.routes, journey.routes, { live }, media.routes]);
}
