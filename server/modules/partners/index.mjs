import { moods } from '../../../modules/recommendations/index.mjs';
import { partnerService, prayerShareService } from './service.mjs';
import { partnerRepository } from './repository.mjs';
import { partnerRoutes, prayerShareRoutes } from './routes.mjs';
export function createPartners({connect,authenticate,requireConsent,env=process.env}){
  return {routes:{...partnerRoutes({authenticate,requireConsent,service:partnerService(partnerRepository(connect),moods)}),
    ...prayerShareRoutes({authenticate,requireConsent,service:prayerShareService(partnerRepository(connect)),enabled:env.PROMISES_PRAYER_JOURNEY_V2==='true'})}};
}
