import { request } from './request.mjs';

const trackPattern = /^[a-zA-Z0-9]{22}$/;

let token;
async function spotifyToken(id, secret) {
  if (token && token.client === id && token.until > Date.now()) return token.value;
  const payload = await request('spotify.oauth', 'https://accounts.spotify.com/api/token', {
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

export async function track(mood) {
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret, SPOTIFY_MARKET: market = 'GB' } = process.env;
  if (!id || !secret) return 'missing_config';
  const direct = trackPattern.test(mood.trackId || '');
  const artist = mood.artist.split(' & ')[0];
  const query = new URLSearchParams({ market });
  if (!direct) {
    query.set('type', 'track');
    query.set('limit', '5');
    query.set('q', 'track:' + mood.song + ' artist:' + artist);
  }
  const path = direct ? 'tracks/' + mood.trackId : 'search';
  const stage = direct ? 'spotify.track' : 'spotify.search';
  const data = await request(stage, 'https://api.spotify.com/v1/' + path + '?' + query, {
    headers: { Authorization: 'Bearer ' + await spotifyToken(id, secret) }
  });
  const lower = text => text.trim().toLowerCase();
  const matching = (direct ? [data] : data.tracks.items).find(t =>
    t.is_playable !== false && t.explicit !== true &&
    /^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(t.external_urls?.spotify) &&
    (lower(t.name) === lower(mood.song) || lower(t.name.split(' - ')[0]) === lower(mood.song)) &&
    t.artists.some(a => lower(a.name) === lower(mood.artist) || lower(a.name) === lower(artist)));
  if (!matching) return null;
  return { song: matching.name, artist: matching.artists.map(a => a.name).join(', '), spotifyUrl: matching.external_urls.spotify };
}
