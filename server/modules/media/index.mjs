import { readings, localMedia } from '../../../modules/recommendations/index.mjs';
import { mediaService } from './service.mjs';
import { mediaRoutes } from './routes.mjs';
import { track } from './providers/spotify.mjs';
import { passage } from './providers/youversion.mjs';

export function createMedia(providers = { track, passage }) {
  const service = mediaService({ readings, localMedia, providers });
  return { routes: mediaRoutes(service) };
}
