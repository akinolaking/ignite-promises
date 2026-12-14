import { moods } from '../../../modules/recommendations/index.mjs';
import { liveRepository } from './repository.mjs';
import { liveService } from './service.mjs';
import { liveRoutes } from './routes.mjs';

export function liveHandler({ connect, authenticate }) {
  const service = liveService({ repository: liveRepository(connect), moods });
  return liveRoutes({ service, authenticate });
}
