import { moods } from '../../../modules/recommendations/index.mjs';
import { partnerService } from './service.mjs';
import { partnerRepository } from './repository.mjs';
import { partnerRoutes } from './routes.mjs';
export function createPartners({connect,authenticate}){
  return {routes:partnerRoutes({authenticate,service:partnerService(partnerRepository(connect),moods)})};
}
