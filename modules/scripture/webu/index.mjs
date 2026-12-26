import p0 from './part0.mjs';
import p1 from './part1.mjs';
import p2 from './part2.mjs';
import p3 from './part3.mjs';
import p4 from './part4.mjs';
import p5 from './part5.mjs';
import p6 from './part6.mjs';
import p7 from './part7.mjs';
import p8 from './part8.mjs';
import p9 from './part9.mjs';
import p10 from './part10.mjs';
import p11 from './part11.mjs';
export const bible=Object.assign({},p0,p1,p2,p3,p4,p5,p6,p7,p8,p9,p10,p11);
export const books=Object.keys(bible);
export const label=([b,c,v])=>books[b]+' '+(c+1)+(v?':'+v:'');
export const valid=ref=>Array.isArray(ref)&&ref.length===3&&ref.every(Number.isInteger)&&
  !!bible[books[ref[0]]]?.[ref[1]]?.some(([v])=>v===ref[2]);
export function step([b,c],delta){
  const n=c+delta;
  if(bible[books[b]][n])return [b,n];
  if(!books[b+delta])return null;
  return [b+delta,delta===1?0:bible[books[b-1]].length-1];
}
export function search(term,limit=60){
  const q=term.trim().toLowerCase().replace(/^psalm /,'psalms ');
  const hits=[];
  if(q.length<2)return hits;
  const exact=/^(.+?)\s+(\d+)(?::(\d+))?$/.exec(q);
  if(exact){
    const b=books.findIndex(name=>name.toLowerCase()===exact[1]);
    const c=Number(exact[2])-1;
    return (bible[books[b]]?.[c]||[]).filter(([v])=>!exact[3]||v===Number(exact[3])).map(([v])=>[b,c,v]);
  }
  for(const [b,name] of books.entries())for(const [c,rows] of bible[name].entries())for(const [v,text] of rows){
    if(text.toLowerCase().includes(q))hits.push([b,c,v]);
    if(hits.length===limit)return hits;
  }
  return hits;
}
