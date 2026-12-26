import { readings } from '../../../modules/recommendations/index.mjs';
import { characterCount, journalLimit, validCountry } from '../../../modules/journey/index.mjs';
import { journeyRepository, spiritualRepository } from './repository.mjs';
import { journeyService, spiritualService } from './service.mjs';
import { journeyRoutes, spiritualRoutes } from './routes.mjs';

export function createJourney({ connect, hasDatabase, authenticate, syncFirstName, syncCountry, requireConsent, env=process.env }) {
  const store = journeyRepository(connect);
  const service = journeyService({ store, hasDatabase, readings, characterCount, journalLimit, validCountry, profileCountry:!!syncCountry });
  return { routes: journeyRoutes({ service, authenticate, syncFirstName, syncCountry }), spiritual:spiritualRoutes({service:spiritualService(spiritualRepository(connect)),authenticate,requireConsent,enabled:env.PROMISES_SPIRITUAL_SYNC_V2==='true'}) };
}
