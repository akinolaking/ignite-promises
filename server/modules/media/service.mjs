import { bad, Problem } from '../../shared/errors.mjs';

// Each provider can fail independently. The catalogue remains available offline.
async function available(load, required) {
  try {
    const data = await load();
    if (data === 'missing_config') return { outcome: 'missing_config' };
    if (!required.every(field => typeof data?.[field] === 'string' && data[field].trim())) {
      return { outcome: 'no_match' };
    }
    return { outcome: 'ok', data };
  } catch {
    return { outcome: 'unavailable' };
  }
}

export function mediaService({ readings, localMedia, providers, report, policy, chapterText }) {
  return {
    chapter(key, principal) {
      if (principal?.adFree !== true) throw new Problem(403, 'Full chapters require Pro');
      const reading = readings.find(row => row.key === key);
      if (!reading) bad('Choose a known theme');
      const chapter = chapterText(reading);
      if (!chapter) throw new Problem(404, 'Chapter unavailable');
      return chapter;
    },
    async resolve(key) {
      const reading = readings.find(row => row.key === key);
      if (!reading) bad('Choose a known theme');
      const local = localMedia(reading);
      const { chapter, ref, trackId, song, artist } = reading;
      const usfm = chapter + '.' + ref.split(':').pop();
      let allowed = { scripture: true, music: true };
      if (policy) {
        try { allowed = await policy(); }
        catch { allowed = null; }
      }
      // Public catalogue metadata only. No request, session, mood or free text
      // crosses either provider interface.
      const [scripture, music] = await Promise.all([
        allowed?.scripture === true
          ? available(() => providers.passage(usfm), ['verse', 'version', 'attribution'])
          : { outcome: 'disabled' },
        allowed?.music === true
          ? available(() => providers.track({ trackId, song, artist }), ['song', 'artist', 'spotifyUrl'])
          : { outcome: 'disabled' }
      ]);
      report(scripture.outcome, music.outcome);
      const passage = scripture.data;
      const track = music.data;
      return {
        sources: {
          scripture: passage ? 'youversion' : 'catalogue',
          music: track ? 'spotify' : 'catalogue'
        },
        bibleUrl: local.bibleUrl, ref,
        verse: passage?.verse ?? local.verse,
        version: passage?.version ?? local.version,
        attribution: passage?.attribution ?? local.attribution,
        song: track?.song ?? local.song,
        artist: track?.artist ?? local.artist,
        spotifyUrl: track?.spotifyUrl ?? local.spotifyUrl,
        ...(Number.isSafeInteger(track?.durationMs) && track.durationMs>0 ? {durationMs:track.durationMs} : {})
      };
    }
  };
}
