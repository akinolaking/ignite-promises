'use client';
import {useEffect,useState} from 'react';
import {reflections} from './illustrations';

export default function Sample(){
  useEffect(()=>{
    const legacy=location.hash.match(/^#live=([a-z0-9]{6})$/i);
    if(legacy)location.replace('https://live.mypromises.xyz/j/'+legacy[1].toUpperCase());
  },[]);
  const [selected,setSelected]=useState(0);
  const [praying,setPraying]=useState(false);
  const moment=reflections[selected];
  return <section id="check-in" className="fold moment" aria-labelledby="moment-title">
    <span id="moment" className="anchor" />
    <div className="bg moment-bg" aria-hidden="true"/><div className="moment-soft" aria-hidden="true"/>
    <div className="fold-label light-label"><span>02 / A moment for you</span><span>Private example</span></div>
    <div className="moment-content">
      <p className="kicker">Come as you are</p>
      <h2 id="moment-title">What’s on your heart today?</h2>
      <p className="moment-intro">Choose how you’re feeling. Nothing you select here is saved.</p>
      <div className="feelings" role="group" aria-label="Choose a feeling">
        {reflections.map(({label},i)=><button key={label} type="button" aria-pressed={selected===i} onClick={()=>{setSelected(i);setPraying(false);}}><img src={'/artwork/mood-'+label.toLowerCase()+'.webp'} alt=""/>{label}</button>)}
      </div>
      <div className="promise" aria-live="polite">
        <span className="promise-label">A promise for this moment</span>
        <h3 id="verse">{moment.verse}</h3><p id="reference">{moment.ref} · WEB</p>
        <button type="button" id="sample-prayer" aria-expanded={praying} aria-controls="prayer-example" onClick={()=>setPraying(!praying)}>{praying?'Close prayer':<>Read a prayer <span aria-hidden="true">↗</span></>}</button>
        <p id="prayer-example" hidden={!praying}>{moment.prayer}</p>
      </div>
    </div>
  </section>
}
