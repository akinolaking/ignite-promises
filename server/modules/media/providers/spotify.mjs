import { createHash } from 'node:crypto';
import { request } from './request.mjs';

const trackPattern = /^[a-zA-Z0-9]{22}$/;

let grant;
function credentialGrant(id, secret) {
  const revision=createHash('sha256').update(JSON.stringify([id,secret])).digest('hex');
  // A replacement secret for the same client must obtain a fresh grant.
  // An earlier grant may finish, but cannot replace this one.
  if (grant?.revision!==revision) grant={revision,token:null,pending:null};
  return grant;
}
async function spotifyToken(current,id,secret) {
  if (current.token?.until>Date.now()) return current.token;
  if (current.pending) return current.pending;
  current.pending=requestToken(id,secret);
  try {
    current.token=await current.pending;
    return current.token;
  } finally { current.pending=null; }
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
  if (typeof payload?.access_token!=='string' || !payload.access_token || /[\r\n]/.test(payload.access_token) ||
      !Number.isFinite(payload.expires_in) || payload.expires_in<=0)
    throw new Error('Spotify authorisation unavailable');
  return {value:payload.access_token,until:Date.now()+(payload.expires_in-60)*1000};
}

export async function track(mood) {
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret, SPOTIFY_MARKET: market = 'GB' } = process.env;
  if (!id || !secret) { grant=undefined; return 'missing_config'; }
  if (!/^[A-Z]{2}$/.test(market)) return 'missing_config';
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
  const current=credentialGrant(id,secret);
  const find=token=>request(stage,'https://api.spotify.com/v1/'+path+'?'+query,{
    headers:{Authorization:'Bearer '+token.value}
  });
  let used=await spotifyToken(current,id,secret);
  if(grant!==current)throw new Error('Provider configuration changed');
  let data;
  try {
    data=await find(used);
  } catch(error) {
    if(error.status!==401)throw error;
    if(current.token===used)current.token=null;
    // A request started before rotation must not refresh retired credentials.
    if(grant!==current)throw error;
    used=await spotifyToken(current,id,secret);
    if(grant!==current)throw error;
    try{data=await find(used);}
    catch(retry){
      if(retry.status===401&&current.token===used)current.token=null;
      throw retry;
    }
  }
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
  const durationMs=matching.duration_ms;
  return {
    song: matching.name, artist: matching.artists.map(a => a.name).join(', '), spotifyUrl: matching.external_urls.spotify,
    ...(Number.isSafeInteger(durationMs) && durationMs>0 ? {durationMs} : {})
  };
}
