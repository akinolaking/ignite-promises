import { readings } from './pairings.mjs';

const publicMedia = ['verse', 'version', 'attribution', 'bibleUrl', 'song', 'artist', 'spotifyUrl'];

export function localMedia(reading) {
  const { chapter, trackId, song, artist } = reading;
  return {
    ...reading, version: 'WEB', attribution: 'World English Bible · Public Domain',
    bibleUrl: 'https://www.bible.com/bible/206/' + chapter,
    spotifyUrl: 'https://open.spotify.com/' +
      (trackId ? 'track/' + trackId : 'search/' + encodeURIComponent(song + ' ' + artist))
  };
}

// Full chapter access is evaluated by the server. No entitlement flag or
// arbitrary reference from the client is accepted as a substitute.
export async function loadChapter(selection, version, request) {
  const reading = readings.find(row => row.id === selection?.id && row.ref === selection?.ref);
  if (!reading || version !== 'WEB' || typeof request !== 'function') return null;
  try {
    const chapter = await request('/api/media?id=' + reading.key + '&chapter=WEB');
    if (chapter?.version !== 'WEB' || chapter.ref !== reading.ref ||
        chapter.title !== reading.ref.split(':')[0] ||
        typeof chapter.attribution !== 'string' || !chapter.attribution.trim() ||
        typeof chapter.text !== 'string' || !chapter.text.startsWith('1 ') ||
        chapter.text.length > 60000) return null;
    return chapter;
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return null;
  }
}

// Accept only an authored pairing. Never construct a provider query from a
// journal, prompt, profile or transcript. The transport only receives its ID.
export async function resolveMedia(selection, request) {
  const reading = readings.find(r => r.key === selection?.key && r.ref === selection?.ref);
  if (!reading) throw new TypeError('Unknown reading');
  const local = localMedia(reading);
  if (!request) return local;
  try {
    const data = await request('/api/media?id=' + encodeURIComponent(reading.key));
    if (data?.ref !== reading.ref || typeof data.verse !== 'string' || !data.verse.trim() ||
        !/^https:\/\/www\.bible\.com\//.test(data.bibleUrl) ||
        !/^https:\/\/open\.spotify\.com\//.test(data.spotifyUrl)) return local;
    for (const key of publicMedia) {
      if (typeof data[key] === 'string' && data[key].trim()) local[key] = data[key];
    }
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    // The catalogue works offline. No retry with the person's words.
  }
  return local;
}
