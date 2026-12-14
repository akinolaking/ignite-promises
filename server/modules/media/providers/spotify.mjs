import { request } from './request.mjs';

const trackPattern = /^[a-zA-Z0-9]{22}$/;

let token;
const pending=new Map();
async function spotifyToken(id,secret) {
  if (token?.client===id && token.until>Date.now()) return token.value;
  // An expanded suggestion list starts four fixed lookups at once. Send
  // only one authorisation request for the same configured client.
  if (pending.has(id)) return pending.get(id);
  const task=requestToken(id,secret);
  pending.set(id,task);
  try {return await task;} finally {pending.delete(id);}
}
async function requestToken(id,secret) {
  const payload = await request('spotify.oauth', 'https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  if (typeof payload?.access_token!=='string' || !payload.access_token || /[\r\n]/.test(payload.access_token)) throw new Error('Spotify authorisation unavailable');
  token = { client: id, value: payload.access_token, until: Date.now() + (payload.expires_in - 60) * 1000 };
  return token.value;
}

export async function track(mood) {
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret, SPOTIFY_MARKET: market = 'GB' } = process.env;
  if (!id || !secret || !/^[A-Z]{2}$/.test(market)) return 'missing_config';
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
  const items=direct ? [data] : data?.tracks?.items;
  if (!Array.isArray(items)) return null;
  const matching=items.find(t=>{
    if (!t || t.is_playable===false || t.explicit===true || t.is_local===true ||
        t.restrictions?.reason || (t.type && t.type!=='track') ||
        (Array.isArray(t.available_markets) && !t.available_markets.includes(market))) return false;
    const link=t.external_urls?.spotify;
    const resolved=typeof link==='string' && /^https:\/\/open\.spotify\.com\/track\/([a-zA-Z0-9]{22})$/.exec(link)?.[1];
    if (!resolved || (t.id && resolved!==t.id) ||
        (direct && resolved!==mood.trackId && t.linked_from?.id!==mood.trackId)) return false;
    if (typeof t.name!=='string' || !t.name || t.name.length>240 ||
        !Array.isArray(t.artists) || !t.artists.length || t.artists.length>20 ||
        !t.artists.every(a=>typeof a?.name==='string' && a.name.trim() && a.name.length<=120)) return false;
    const title=lower(t.name);
    return (title===lower(mood.song) || lower(t.name.split(' - ')[0])===lower(mood.song)) &&
      t.artists.some(a=>lower(a.name)===lower(mood.artist) || lower(a.name)===lower(artist));
  });
  if (!matching) return null;
  return { song: matching.name, artist: matching.artists.map(a => a.name).join(', '), spotifyUrl: matching.external_urls.spotify };
}
