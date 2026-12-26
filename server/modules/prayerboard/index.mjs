import {gatheringPassage} from '../../../modules/scripture/gathering.mjs';
import {boardRepository} from './repository.mjs';
import {boardService} from './service.mjs';
import {boardRoutes} from './routes.mjs';
export function prayerBoard({connect,authenticate,requireConsent,env}){
 const service=boardService({repository:boardRepository(connect),env,gatheringPassage});
 return boardRoutes({service,authenticate,requireConsent,enabled:env.PROMISES_PRAYER_BOARD_V3==='true'||env.PROMISES_DECISION_V3==='true'});
}
