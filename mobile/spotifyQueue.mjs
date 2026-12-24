import { readings, resolveMedia, songSuggestions } from '../modules/recommendations/index.mjs';

export const listeningLimitMs=15*60*1000;
const direct=/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/;
const byTitle=new Map(readings.map(row=>[row.song.toLowerCase(),row]));
const byKey=new Map(readings.map(row=>[row.key,row]));

function track(row){
  return {
    title:row.song,artist:row.artist,key:'spotify:'+row.song,
    link:row.trackId?'https://open.spotify.com/track/'+row.trackId:
      'https://open.spotify.com/search/'+encodeURIComponent(row.song+' '+row.artist)
  };
}

export const featuredSongs=[
  track(byKey.get('worried')),track(byKey.get('lost')),
  track({song:'Goodness of God',artist:'Bethel Music',trackId:'1hDgFA6aEFjbSxab5krJOx'}),
  track({song:'Promises',artist:'Maverick City Music',trackId:'0aZFEiDKLK2B4gzPaGCZVm'})
];

export function findSong(key){
  if(typeof key!=='string'||!key.startsWith('spotify:'))return;
  const name=key.slice(8).toLowerCase();
  const row=byTitle.get(name)||byTitle.get(name.split(' - ')[0]);
  return row?track(row):featuredSongs.find(item=>item.key===key);
}

// A journal entry and an open reading have slightly different shapes. Never
// pick a fresh passage for an older entry, or send the member's text upstream.
export function musicPlan(moment){
  const reading=readings.find(row=>row.id===(moment?.moodId||moment?.id)&&row.ref===moment?.ref);
  const keys=reading?[reading.key,...songSuggestions({
    ...reading,prayer:moment.context?.prayer??moment.prayer,
    moodIds:moment.context?.moodIds??moment.moodIds,prayerTopic:moment.prayerTopic
  }).map(item=>item.key)]:['worried','peaceful','grateful','lost'];
  const first=reading?track(reading):null;
  if(first&&direct.test(moment.spotifyUrl)&&findSong('spotify:'+moment.song)?.key===first.key&&
      Number.isSafeInteger(moment.durationMs)&&moment.durationMs>0){
    first.link=moment.spotifyUrl;
    first.durationMs=moment.durationMs;
  }
  return {key:keys.join('/'),keys,first};
}

export function formatDuration(ms){
  const seconds=Math.ceil(ms/1000);
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

// A listening list opens individual verified tracks in Spotify. It does not
// start playback, take control of a device or mutate a Spotify account queue.
export async function buildListeningList(plan,api,signal){
  const candidates=plan.keys.map(key=>byKey.get(key)).filter(Boolean);
  const results=await Promise.all(candidates.map(row=>resolveMedia(row,
    path=>api(path,'GET',undefined,signal))));
  if(signal?.aborted)return;
  let durationMs=0;
  const items=[];
  for(const [index,row] of results.entries()){
    const {spotifyUrl:link,durationMs:length}=row;
    if(!direct.test(link)||!Number.isSafeInteger(length)||length<=0||
        length>listeningLimitMs-durationMs||items.some(item=>item.link===link))continue;
    items.push({...track(candidates[index]),link,durationMs:length,title:row.song,artist:row.artist});
    durationMs+=length;
  }
  return {key:plan.key,items,durationMs};
}
