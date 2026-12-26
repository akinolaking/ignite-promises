import {notificationRepository} from './repository.mjs';
import {notificationService} from './service.mjs';
import {notificationRoutes} from './routes.mjs';
export function createNotifications({connect,authenticate,enabled,requireConsent}) {
  const service=notificationService(notificationRepository(connect));
  return {routes:notificationRoutes({service,authenticate,enabled,requireConsent})};
}
