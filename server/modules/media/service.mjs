import { bad } from '../../shared/errors.mjs';

// Each provider can fail independently. The catalogue remains available offline.
async function available(load) {
  try { return await load(); }
  catch { return null; }
}

export function mediaService({ readings, localMedia, providers }) {
  return {
    async resolve(key) {
      const reading = readings.find(row => row.key === key);
      if (!reading) bad('Choose a known theme');
      const local = localMedia(reading);
      const { chapter, ref, trackId, song, artist } = reading;
      const usfm = chapter + '.' + ref.split(':').pop();
      // Public catalogue metadata only. No request, session, mood or free text
      // crosses either provider interface.
      const [passage, track] = await Promise.all([
        available(() => providers.passage(usfm)),
        available(() => providers.track({ trackId, song, artist }))
      ]);
      return {
        bibleUrl: local.bibleUrl, ref,
        verse: passage?.verse ?? local.verse,
        version: passage?.version ?? local.version,
        attribution: passage?.attribution ?? local.attribution,
        song: track?.song ?? local.song,
        artist: track?.artist ?? local.artist,
        spotifyUrl: track?.spotifyUrl ?? local.spotifyUrl
      };
    }
  };
}
