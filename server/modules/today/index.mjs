import {todayRoutes} from './routes.mjs';
import {todayRepository} from './repository.mjs';
import {todayService} from './service.mjs';
import * as calendar from '../../../modules/today/index.mjs';
export function createToday({connect,authenticate,authenticateEditorial,env,requireConsent}){
 return todayRoutes(todayService(todayRepository(connect),{env,requireConsent,calendar}),{authenticate,authenticateEditorial});
}
