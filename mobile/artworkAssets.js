// Original, bundled decorative artwork. No remote requests or user-derived images.
import React, {useState} from 'react';
import {Image} from 'react-native';
export const artworkEnabled=process.env.EXPO_PUBLIC_PROMISES_ARTWORK_V5==='true';
const sources=Object.freeze({
  'bible-open-book':require('./assets/promises-artwork/bible-open-book.png'),
  'card-landscape-blue':require('./assets/promises-artwork/card-landscape-blue.png'),
  'card-landscape-green':require('./assets/promises-artwork/card-landscape-green.png'),
  'card-landscape-night':require('./assets/promises-artwork/card-landscape-night.png'),
  'card-landscape-purple':require('./assets/promises-artwork/card-landscape-purple.png'),
  'care-acknowledgement':require('./assets/promises-artwork/care-acknowledgement.png'),
  'commit-to-christ':require('./assets/promises-artwork/commit-to-christ.png'),
  'cover-comfort':require('./assets/promises-artwork/cover-comfort.png'),
  'cover-gratitude':require('./assets/promises-artwork/cover-gratitude.png'),
  'cover-hope':require('./assets/promises-artwork/cover-hope.png'),
  'cover-joy':require('./assets/promises-artwork/cover-joy.png'),
  'cover-reflection':require('./assets/promises-artwork/cover-reflection.png'),
  'cover-rest':require('./assets/promises-artwork/cover-rest.png'),
  'deepen-commitment':require('./assets/promises-artwork/deepen-commitment.png'),
  'empty-bookmarks':require('./assets/promises-artwork/empty-bookmarks.png'),
  'empty-notifications':require('./assets/promises-artwork/empty-notifications.png'),
  'empty-private-requests':require('./assets/promises-artwork/empty-private-requests.png'),
  'faith-chapel':require('./assets/promises-artwork/faith-chapel.png'),
  'faith-cover-default':require('./assets/promises-artwork/faith-cover-default.png'),
  'faith-dove':require('./assets/promises-artwork/faith-dove.png'),
  'gathering-sunset':require('./assets/promises-artwork/gathering-sunset.png'),
  'journey-notebook':require('./assets/promises-artwork/journey-notebook.png'),
  'landing-horizon':require('./assets/promises-artwork/landing-horizon.png'),
  'ministry-application':require('./assets/promises-artwork/ministry-application.png'),
  'mood-angry':require('./assets/promises-artwork/mood-angry.png'),
  'mood-financial':require('./assets/promises-artwork/mood-financial.png'),
  'mood-grateful':require('./assets/promises-artwork/mood-grateful.png'),
  'mood-hopeful':require('./assets/promises-artwork/mood-hopeful.png'),
  'mood-lonely':require('./assets/promises-artwork/mood-lonely.png'),
  'mood-lost':require('./assets/promises-artwork/mood-lost.png'),
  'mood-overwhelmed':require('./assets/promises-artwork/mood-overwhelmed.png'),
  'mood-peaceful':require('./assets/promises-artwork/mood-peaceful.png'),
  'mood-sad':require('./assets/promises-artwork/mood-sad.png'),
  'mood-tired':require('./assets/promises-artwork/mood-tired.png'),
  'mood-uncertain':require('./assets/promises-artwork/mood-uncertain.png'),
  'mood-worried':require('./assets/promises-artwork/mood-worried.png'),
  'offline':require('./assets/promises-artwork/offline.png'),
  'ops-calendar':require('./assets/promises-artwork/ops-calendar.png'),
  'ops-care-inbox':require('./assets/promises-artwork/ops-care-inbox.png'),
  'ops-editorial':require('./assets/promises-artwork/ops-editorial.png'),
  'ops-feedback':require('./assets/promises-artwork/ops-feedback.png'),
  'ops-members':require('./assets/promises-artwork/ops-members.png'),
  'ops-prayer-board':require('./assets/promises-artwork/ops-prayer-board.png'),
  'ops-quiet-queue':require('./assets/promises-artwork/ops-quiet-queue.png'),
  'ops-search-empty':require('./assets/promises-artwork/ops-search-empty.png'),
  'ops-tech-status':require('./assets/promises-artwork/ops-tech-status.png'),
  'prayer-care':require('./assets/promises-artwork/prayer-care.png'),
  'prayer-private':require('./assets/promises-artwork/prayer-private.png'),
  'quiet-candle':require('./assets/promises-artwork/quiet-candle.png'),
  'quiet-window':require('./assets/promises-artwork/quiet-window.png'),
  'room-conversation':require('./assets/promises-artwork/room-conversation.png'),
  'room-ended':require('./assets/promises-artwork/room-ended.png'),
  'room-lobby':require('./assets/promises-artwork/room-lobby.png'),
  'room-prayer':require('./assets/promises-artwork/room-prayer.png'),
  'room-scripture':require('./assets/promises-artwork/room-scripture.png'),
  'room-worship':require('./assets/promises-artwork/room-worship.png'),
  'saved-scripture':require('./assets/promises-artwork/saved-scripture.png'),
  'spiritual-rhythm':require('./assets/promises-artwork/spiritual-rhythm.png'),
  'today-dawn':require('./assets/promises-artwork/today-dawn.png'),
  'wallpaper-first-light':require('./assets/promises-artwork/wallpaper-first-light.png'),
  'wallpaper-preview-first-light':require('./assets/promises-artwork/wallpaper-preview-first-light.png'),
  'wallpaper-preview-still-water':require('./assets/promises-artwork/wallpaper-preview-still-water.png'),
  'wallpaper-still-water':require('./assets/promises-artwork/wallpaper-still-water.png'),
  'worship-listening':require('./assets/promises-artwork/worship-listening.png'),
});
export const artworkIds=Object.freeze(Object.keys(sources));
export function artworkSource(id){return artworkEnabled&&Object.hasOwn(sources,id)?sources[id]:null}
export function Artwork({id,style,resizeMode='cover',fallback=null,testID,accessibilityLabel,onLoad,onError}){
 const [failedId,setFailedId]=useState(null);
 const source=artworkSource(id);
 if(!source||failedId===id)return fallback;
 const labelled=Boolean(accessibilityLabel);
 return <Image key={id} source={source} style={style} resizeMode={resizeMode} testID={testID}
  accessible={labelled} accessibilityLabel={labelled?accessibilityLabel:undefined}
  accessibilityElementsHidden={!labelled} importantForAccessibility={labelled?'yes':'no-hide-descendants'}
  onLoad={onLoad} onError={event=>{setFailedId(id);onError?.(event)}}/>;
}
