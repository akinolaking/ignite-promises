import {feedbackRoutes} from './routes.mjs';
import {feedbackRepository} from './repository.mjs';
import {feedbackService} from './service.mjs';
import {cleanScreenshot} from './screenshot.mjs';
export function createFeedback({connect,authenticate,authenticateEditorial,env,requireConsent}){
 return {routes:feedbackRoutes({service:feedbackService(feedbackRepository(connect),cleanScreenshot),authenticate,authenticateEditorial,env,requireConsent})};
}
