import { readings, localMedia, chapterText } from '../../../modules/recommendations/index.mjs';
import { mediaService } from './service.mjs';
import { mediaRoutes } from './routes.mjs';
import { track } from './providers/spotify.mjs';
import { passage, licensedPassage, entitlementStatus, approvedOnlineEdition } from './providers/youversion.mjs';

export function createMedia(providers = { track, passage, licensedPassage, entitlementStatus, approvedOnlineEdition }, { authenticate, policy } = {}) {
  // The event contains only fixed outcome labels. Never pass requests,
  // catalogue data, provider responses or caught exceptions to the logger.
  const report = (youversion, spotify) => {
    console.info(JSON.stringify({ event: 'media.providers', youversion, spotify }));
  };
  const service = mediaService({ readings, localMedia, providers, report, policy, chapterText });
  return { routes: mediaRoutes(service, authenticate) };
}
