import { moods } from '../../../modules/recommendations/index.mjs';
import { liveRepository } from './repository.mjs';
import { liveService } from './service.mjs';
import { createRelay } from './relay.mjs';
import { liveRoutes } from './routes.mjs';

export function liveHandler({ connect, authenticate, env=process.env }) {
  const service = liveService({ repository: liveRepository(connect), moods, relay:createRelay(env) });
  return liveRoutes({ service, authenticate });
}
