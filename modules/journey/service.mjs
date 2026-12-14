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
  if (reflection?.trim()) data.reflection = reflection.trim();
  const entry = api ? await api(entriesPath, 'POST', data) : data;
  if (entry?.day !== day || entry.moodId !== moodId || entry.ref !== ref) {
    throw new Error('Could not verify the saved entry.');
  }
  return mergeEntry(entries, entry);
}

export async function savePreferences(data, api) {
  const profile = {};
  for (const key of ['name', 'goal', 'showScore', 'scene', 'tradition']) {
    if (Object.hasOwn(data, key)) profile[key] = data[key];
  }
  if (api) await api(profilePath, 'PUT', { profile });
  return profile;
}

export async function clearEntries(api) {
  if (api) await api(entriesPath, 'DELETE');
  return [];
}
