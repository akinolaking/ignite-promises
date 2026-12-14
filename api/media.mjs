import { readings } from '../pairings.mjs';
import { bad, endpoint } from './_lib/server.mjs';

// The API looks up independently curated content. It accepts no transcript or free-form search.
const trackPattern = /^[a-zA-Z0-9]{22}$/;
const fallbackSong = mood => ({
  song: mood.song,
  artist: mood.artist,
  spotifyUrl: trackPattern.test(mood.trackId || '')
    ? 'https://open.spotify.com/track/' + mood.trackId
    : 'https://open.spotify.com/search/' + encodeURIComponent(mood.song + ' ' + mood.artist)
});

async function request(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(3000), redirect: 'error' });
  if (!res.ok) throw new Error('Provider unavailable');
  return res.json();
}

async function scripture(mood) {
  const bibleUrl = 'https://www.bible.com/bible/206/' + mood.chapter;
  const local = { bibleUrl, verse: mood.verse, ref: mood.ref, version: 'WEB', attribution: 'World English Bible · Public Domain' };
  const key = process.env.YVP_APP_KEY;
  if (!key) return local;
  const usfm = mood.chapter + '.' + mood.ref.split(':').pop();
  try {
    const payload = await request('https://api.youversion.com/v1/bibles/206/passages/' + usfm + '?format=text', {
      headers: { 'x-yvp-app-key': key }
    });
    if (payload.id !== usfm || typeof payload.content !== 'string' || !payload.content.trim()) return local;
    return { ...local, verse: payload.content, version: 'WEBUS', attribution: 'World English Bible, American English Edition · Public Domain · YouVersion' };
  } catch { return local; }
}

let token;
async function spotifyToken(id, secret) {
  if (token && token.client === id && token.until > Date.now()) return token.value;
  const payload = await request('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  if (!payload.access_token) throw new Error('Spotify authorisation unavailable');
  token = { client: id, value: payload.access_token, until: Date.now() + (payload.expires_in - 60) * 1000 };
  return token.value;
}

async function music(mood) {
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret, SPOTIFY_MARKET: market = 'GB' } = process.env;
  const local = fallbackSong(mood);
  if (!id || !secret) return local;
  try {
    const direct = trackPattern.test(mood.trackId || '');
    const artist = mood.artist.split(' & ')[0];
    const query = new URLSearchParams({ market });
    if (!direct) {
      query.set('type', 'track');
      query.set('limit', '5');
      query.set('q', 'track:' + mood.song + ' artist:' + artist);
    }
    const path = direct ? 'tracks/' + mood.trackId : 'search';
    const data = await request('https://api.spotify.com/v1/' + path + '?' + query, {
      headers: { Authorization: 'Bearer ' + await spotifyToken(id, secret) }
    });
    const lower = text => text.trim().toLowerCase();
    const track = (direct ? [data] : data.tracks.items).find(t =>
      t.is_playable !== false && t.explicit !== true &&
      /^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(t.external_urls?.spotify) &&
      lower(t.name.split(' - ')[0]) === lower(mood.song) &&
      t.artists.some(a => lower(a.name) === lower(artist)));
    if (!track) return local;
    return { song: track.name, artist: track.artists.map(a => a.name).join(', '), spotifyUrl: track.external_urls.spotify };
  } catch { return local; }
}

export default endpoint(['GET'], async req => {
  const params = new URL(req.url, 'https://promises.invalid').searchParams;
  const mood = readings.find(m => m.key === params.get('id'));
  if (!mood || params.size !== 1) bad('Choose a known theme');
  const [passage, track] = await Promise.all([scripture(mood), music(mood)]);
  return { ...passage, ...track };
});
