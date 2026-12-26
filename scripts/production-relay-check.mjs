// Intentionally one-shot production acceptance. No automatic production
// activation, no staging migration, no billing or current-member mutations.
import {checkProductionRelayHosted,productionRelayCheckEligible} from './elevation-relay-check.mjs';
if(process.env.PROMISES_PRODUCTION_RELAY_CHECK==='true'){
 if(!productionRelayCheckEligible(process.env))throw Error('Refusing production relay check: exact runtime binding not verified');
 await checkProductionRelayHosted();
}
