import { readings, resolveMedia, songSuggestions } from '../modules/recommendations/index.mjs';

export const listeningLimitMs=15*60*1000;
const direct=/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/;
const byTitle=new Map(readings.map(row=>[row.song.toLowerCase(),row]));
const byKey=new Map(readings.map(row=>[row.key,row]));

// Public track identifiers only. Live durations still come from the media API.
const catalogueIds={
  "worried": "524KQvc46Y1X6HRomMKoBJ",
  "worried-2": "6iMzeLAXynEt62vhtZhiPd",
  "grateful": "4VI7berVSzuaBt1BGrBksC",
  "worried-3": "6pMnEX2iBcqQtUyIl1L6Oo",
  "grateful-3": "14HrSWGYPCDwqAcVFUYKsq",
  "grateful-2": "4lFtyR5WB62O6dsFK02iqP",
  "peaceful": "1OAAWiqcdvXWEiMWFs3yB7",
  "peaceful-2": "4Rntee5GvdW2UNmYlOg6hX",
  "peaceful-3": "5QesHmwGaGWN4afSDPHfbN",
  "lost": "4WBGWowkttFkVlxULnCWKP",
  "lost-3": "5VMPBdWTXlBkTOinoxfhHI",
  "lost-2": "0Iahiy5y1VEmuwTFb65tG8",
  "tired-2": "4bBcbuFQXJHxvyTLPCZaWm",
  "tired": "7kfGUkFvi8d5KPsaKdSXgs",
  "tired-3": "6iha1ZUpCGUJrrQLDSFYux",
  "sad": "1JChWDE8DVlmZ9NbzLqeXj",
  "sad-3": "6lV8cAancMB859zfBUqpPZ",
  "sad-2": "05OD2x7K0pMZNLfFBUasmp",
  "overwhelmed-2": "3g7bn09uvp9jkMAW0jXOms",
  "overwhelmed": "7rHwhX0karMlTmXNjEXg3l",
  "overwhelmed-3": "62M9yafZsSRzlsphzeJPGo",
  "uncertain": "3iOpiHDobxZO7S4p9Y2Fgu",
  "uncertain-3": "4908mwb34dqgcaxHeFjitw",
  "uncertain-2": "0XmK2zPgY1t1msdf1jyhHw",
  "financial": "7yu4816uyIqXiPvALxL44y",
  "financial-2": "6afR9jLXusVj7HJMvP8Rt9",
  "lonely": "48LRu8wJeDbUaAlZMg7fBF",
  "financial-3": "6o0ScYentB1u59uQVz8dCI",
  "lonely-2": "0rybuLvGmGWAbdKQGZMlSp",
  "lonely-3": "6qG3v7oYN1oLsD80tTykVc",
  "hopeful-2": "0CJjzOsUXKb99TQA7zFJfQ",
  "hopeful": "5d9RSSwDvlTyuwfmeafUah",
  "angry": "4EHWldZTas5KUyFtT0rQlY",
  "hopeful-3": "7l6tddi3pQA3E9UXJUBpsZ",
  "angry-3": "6KcKrUPxaf7NRH1zFasw55",
  "angry-2": "5sIpifr43qTdWgphA9caLK"
};

function track(row){
  const id=row.trackId||catalogueIds[row.key];
  return {
    title:row.song,artist:row.artist,key:'spotify:'+row.song,
    link:id?'https://open.spotify.com/track/'+id:
      'https://open.spotify.com/search/'+encodeURIComponent(row.song+' '+row.artist)
  };
}

export const featuredSongs=[
  track(byKey.get('worried')),track(byKey.get('lost')),
  track({song:'Goodness of God',artist:'Bethel Music',trackId:'1hDgFA6aEFjbSxab5krJOx'}),
  track({song:'Promises',artist:'Maverick City Music',trackId:'0aZFEiDKLK2B4gzPaGCZVm'})
];

export const allSongs=[...readings.map(track),...featuredSongs.slice(2)]
  .sort((a,b)=>a.title.localeCompare(b.title));
export function searchSongs(input){
  const words=input.trim().toLowerCase().split(/\s+/);
  return allSongs.filter(t=>words.every(w=>(t.title+' '+t.artist).toLowerCase().includes(w)));
}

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
