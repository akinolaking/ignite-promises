// Original Promises score. A single signed 16-bit mono WAV is used for
// local playback and the room feed. Mobile yields between synthesis batches.
export const scoreRate=22050;
const scale = {
  still:[0,5,9,7], rise:[5,7,0,9], rest:[9,5,0,7]
};
export const tempos=Object.freeze([60,72,84]);
export const knownArrangement=([key,tempo])=>typeof key==='string'&&Object.hasOwn(scale,key)&&tempos.includes(tempo);

export function* renderScore(key,tempo){
  if(!knownArrangement([key,tempo]))throw Error('Unknown arrangement');
  const rate=scoreRate, beat=60/tempo;
  const count=Math.round(rate*beat*16), bytes=count*2;
  const buffer=new ArrayBuffer(44+bytes), wave=new DataView(buffer);
  const chars=(at,value)=>[...value].forEach((ch,i)=>wave.setUint8(at+i,ch.charCodeAt(0)));
  chars(0,'RIFF');wave.setUint32(4,36+bytes,true);chars(8,'WAVEfmt ');
  wave.setUint32(16,16,true);wave.setUint16(20,1,true);wave.setUint16(22,1,true);
  wave.setUint32(24,rate,true);wave.setUint32(28,rate*2,true);
  wave.setUint16(32,2,true);wave.setUint16(34,16,true);chars(36,'data');
  wave.setUint32(40,bytes,true);
  const f=note=>2*Math.PI*130.81278*2**(note/12);
  const chords=scale[key].map(n=>[n,n+(n===9?3:4),n+7,n+12].map(f));
  for(let i=0;i<count;i++){
    if(i>0 && i%12288===0)yield;
    const t=i/rate,q=t/beat,bar=Math.floor(q/4),part=Math.floor(q%4);
    const freqs=chords[bar],age=t-4*bar*beat, noteAge=age-part*beat;
    const swell=Math.min(1,age/.35,(4*beat-age)/.6);
    const bell=Math.min(1,noteAge/.04,(beat-noteAge)/.18)*Math.exp(-2*noteAge);
    const tone=freqs.reduce((sum,a)=>sum+Math.sin(a*age),0)*swell*.08+
      .13*bell*Math.sin(freqs[[2,0,3,1][part]]*2*noteAge);
    wave.setInt16(44+i*2,Math.round(tone*32767),true);
  }
  return buffer;
}
