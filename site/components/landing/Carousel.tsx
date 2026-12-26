'use client';
import {useRef, useState, type ReactNode} from 'react';

export default function Carousel({id,label,countLabel,names,children,light=false,className=''}:{
  id:string; label:string; countLabel:string; names:string[]; children:ReactNode[]; light?:boolean; className?:string;
}) {
  const [active,setActive]=useState(0);
  const touch=useRef<{x:number;y:number}|null>(null);
  const show=(i:number)=>setActive((i+names.length)%names.length);
  const number=(n:number)=>String(n).padStart(2,'0');
  return <section id={id} className={'fold carousel '+className} aria-label={label} aria-roledescription="carousel" data-carousel data-active={active}
    onKeyDown={e=>{if((e.target as HTMLElement).closest('a,input,textarea,select'))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();show(active+(e.key==='ArrowRight'?1:-1));}}}
    onTouchStart={e=>{const t=e.touches[0]; touch.current={x:t.clientX,y:t.clientY};}}
    onTouchCancel={()=>{touch.current=null;}}
    onTouchEnd={e=>{const start=touch.current;touch.current=null;if(!start)return;const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.4)show(active+(dx<0?1:-1));}}>
    <div className={'fold-label'+(light?' light-label':'')}><span>{countLabel}</span><span className="count" aria-live="polite">{number(active+1)} / {number(names.length)}</span></div>
    <div className="slides">{children.map((child,i)=><article className={'slide '+(light?'access-slide':'art-slide')} aria-roledescription="slide" aria-label={`${i+1} of ${names.length} — ${names[i]}`} key={names[i]} hidden={i!==active}>{child}</article>)}</div>
    <div className={'carousel-controls'+(light?' access-controls':'')} role="group" aria-label={label+' slides'}>
      <button type="button" className="arrow prev" aria-label={'Previous '+label+' slide'} onClick={()=>show(active-1)}>‹</button>
      <div className="dots">{names.map((name,i)=><button key={name} type="button" className="dot" aria-label={`Show ${name} (slide ${i+1})`} aria-current={i===active} onClick={()=>show(i)} />)}</div>
      <button type="button" className="arrow next" aria-label={'Next '+label+' slide'} onClick={()=>show(active+1)}>›</button>
    </div>
  </section>
}
