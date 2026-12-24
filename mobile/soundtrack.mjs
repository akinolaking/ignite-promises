const titles=[
  'In the quiet','Let joy rise','Held close','A new morning','Room to breathe','Steady ground',
  'Beside the water','A song of thanks','Through the valley','First light','Be still','Take heart',
  'A gentle place','A grateful heart','In your arms','Mercies anew','Evening prayer','Quiet strength',
  'A moment of peace','Gladness','A light in sorrow','New beginnings','Rest here','Stand firm',
  'In the shelter','Songs of praise','Near to me','An open door','Let go','One more step',
  'A quiet hour','Full of joy','Grace for today'
];
export const originals=titles.map((title,i)=>({key:'hymn-'+i,title,artist:'Promises',durationMs:(i===0?134:104)*1000}));
const moodOrder={
  worried:[4,0,5],grateful:[1,3,5],peaceful:[0,4,3],lost:[3,0,5],
  tired:[4,0,2],sad:[2,4,0],overwhelmed:[0,4,5],uncertain:[3,5,0],
  financial:[5,0,3],lonely:[2,0,3],hopeful:[3,1,5],angry:[0,4,2]
};
export function forMoment(moment){
  const ids=moment?.moodIds?.length?moment.moodIds:[moment?.moodId||moment?.id];
  const groups=[...new Set([...ids.flatMap(id=>moodOrder[id]?.slice(0,1)||[]),...(moodOrder[ids[0]]||[0,4,3])])];
  // A saved passage reopens the same queue, even when offline.
  const seed=Array.from(moment?.ref||'').reduce((a,c)=>a+c.charCodeAt(0),0);
  const result=[];
  let ms=0;
  for(let round=0;round<3;round++)for(const group of groups){
    const matching=originals.filter((_,i)=>i%6===group);
    const track=matching[(seed+round)%matching.length];
    if(track&&!result.includes(track)&&ms+track.durationMs<=900000){
      result.push(track);ms+=track.durationMs;
    }
  }
  return result;
}
export const clock=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
