import { characterCount, journalLimit } from './limits.mjs';

// A guest's history lives in the caller. The authenticated API is passed in
// for a single operation and owns cancellation when that account changes.
const entriesPath = '/api/entries';
const profilePath = '/api/me';

export function mergeEntry(entries, entry) {
  const previous = entries.find(row => row.day === entry.day);
  const next = { ...entry, reflection: entry.reflection || previous?.reflection || '' };
  return [next, ...entries.filter(row => row.day !== next.day)]
    .sort((a, b) => b.day.localeCompare(a.day));
}

export async function saveEntry(entries, { moodId, day, ref, reflection }, api) {
  // Only an explicitly saved note can accompany the confirmed reading.
  const data = { moodId, day, ref };
  if (reflection?.trim()) {
    data.reflection = reflection.trim();
    if (data.reflection.length > 32000 || characterCount(data.reflection) > journalLimit(Boolean(api))) {
      throw new Error('This reflection is too long.');
    }
  }
  const entry = api ? await api(entriesPath, 'POST', data) : data;
  if (entry?.day !== day || entry.moodId !== moodId || entry.ref !== ref) {
    throw new Error('Could not verify the saved entry.');
  }
  return mergeEntry(entries, entry);
}

export async function savePreferences(data, api) {
  const profile = {};
  for (const key of ['name', 'goal', 'showScore', 'scene', 'tradition', 'translation']) {
    if (Object.hasOwn(data, key)) profile[key] = data[key];
  }
  if (api) await api(profilePath, 'PUT', { profile });
  return profile;
}

export async function clearEntries(api) {
  if (api) await api(entriesPath, 'DELETE');
  return [];
}

// Downloads are an explicit owner action. Never merge exported records into
// the active view, as it may be limited to the last 30 days.
export async function downloadJourney(api, stillCurrent = () => true) {
  const history = [];
  let profile, before;
  do {
    if (!stillCurrent()) throw new Error('Your session changed');
    const page = await api('/api/me?export=1' + (before ? '&before=' + before : ''));
    if (!stillCurrent() || !page?.sync || !Array.isArray(page.history)) {
      throw new Error('Could not complete the export.');
    }
    profile ??= page.profile;
    history.push(...page.history);
    if (page.nextBefore && (!/^\d{4}-\d{2}-\d{2}$/.test(page.nextBefore) ||
        page.nextBefore !== page.history.at(-1)?.day || (before && page.nextBefore >= before))) {
      throw new Error('Invalid export page');
    }
    before = page.nextBefore;
  } while (before);
  return { profile, history };
}
