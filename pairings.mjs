import { moods } from './catalogue.mjs';
import { alternatives } from './alternatives.mjs';

// Only authored pairings can be resolved. The user confirms the mood first.
// A different song needs its own lookup, never the first track's Spotify ID.
export const readings = moods.flatMap(mood => {
  const {trackId, ...base} = mood;
  return [{...mood, key:mood.id}, {...base, ...alternatives[mood.id], key:mood.id+'-2'}];
});

export function chooseReading(id, history=[], preference, savedRef) {
  const [first,second]=readings.filter(item=>item.id===id);
  if(!first)return undefined;
  if(savedRef) return [first,second].find(p=>p.ref===savedRef);
  if(preference===true)return second;
  if(preference===false)return first;
  // If the description is ambiguous, vary the most recently saved pairing.
  const recent=history.find(item=>item.moodId===id);
  return recent?.ref===first.ref ? second : first;
}
