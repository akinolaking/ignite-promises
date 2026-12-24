import {chooseReading,localMedia} from '../modules/recommendations/index.mjs';

// A saved check-in is a snapshot. In particular, visiting it must never run
// the matching or prayer generator again. Entries predating prayer snapshots
// use the exact, authored words for their saved reference.
export function savedMoment(entry) {
  if(!entry?.ref)return null;
  const selection=chooseReading(entry.moodId,[],undefined,entry.ref);
  if(!selection)return null;
  const context=entry.context;
  return {
    ...localMedia(selection),
    moodIds:context?.moodIds?.length?context.moodIds:[entry.moodId],
    ownFeeling:context?.ownFeeling||'',
    prayer:context?.prayer||selection.prayer,
    prayerSource:context?.source||'Guided prayer',
    reopened:true,confirmedAt:null,
  };
}

// The daily invitation is a reading, not evidence that the person has
// checked in or identified with the feeling behind a catalogue entry.
export const dailyVerse=localMedia(chooseReading('uncertain',[],undefined,'Psalm 56:3'));
export const defaultVerse=localMedia(chooseReading('worried',[],undefined,'Psalm 46:1'));
