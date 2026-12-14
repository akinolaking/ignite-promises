import { readings } from '../../../modules/recommendations/index.mjs';
import { journeyRepository } from './repository.mjs';
import { journeyService } from './service.mjs';
import { journeyRoutes } from './routes.mjs';

export function createJourney({ connect, hasDatabase, authenticate }) {
  const store = journeyRepository(connect);
  const service = journeyService({ store, hasDatabase, readings });
  return { routes: journeyRoutes({ service, authenticate }) };
}
