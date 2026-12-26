import {faithRepository} from './repository.mjs';
import {faithService} from './service.mjs';
import {faithRoutes} from './routes.mjs';
export function createFaith({connect,authenticate,authenticateEditorial,env,requireConsent}){
 return faithRoutes(faithService(faithRepository(connect),{env,requireConsent}),{authenticate,authenticateEditorial});
}
