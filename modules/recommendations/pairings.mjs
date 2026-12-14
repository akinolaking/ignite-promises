import { moods } from './catalogue.mjs';
import { alternatives } from './alternatives.mjs';
import { contextual, contextMatches, clarifyChoice } from './context.mjs';

// Only authored pairings can be resolved. The user confirms the mood first.
// A different song needs its own lookup, never the first track's Spotify ID.
export const readings = moods.flatMap(mood => {
  const {trackId, ...base} = mood;
  return [
    {...mood, key:mood.id},
    {...base, ...alternatives[mood.id], key:mood.id+'-2'},
    {...base, ...contextual[mood.id], key:mood.id+'-3'}
  ];
});

export function chooseReading(id, history=[], preference, savedRef, context={}) {
  const options = readings.filter(item => item.id === id);
  if (!options.length) return undefined;
  if (savedRef) return options.find(item => item.ref === savedRef);
  if (contextMatches(id,context)) return options[2];
  const clarified=clarifyChoice(id,context);
  if (clarified!==undefined) return options[clarified];
  // Avoid assuming this person cannot afford food merely because they
  // confirmed money pressure. Require a food cue for the literal request.
  if (id==='financial') return options[0];
  if (typeof preference === 'boolean') return options[Number(preference)];
  // A context-specific passage may assume mourning or generosity. Without
  // affirmative evidence vary only the two more general alternatives.
  const recent = history.find(item => item.moodId === id);
  return recent?.ref === options[0].ref ? options[1] : options[0];
}
