'use client';

import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Mark, reflections } from './illustrations';
import s from '../../app/landing.module.css';

export default function Sample() {
  useEffect(()=>{
    const legacy=location.hash.match(/^#live=([a-z0-9]{6})$/i)
    if(legacy)location.replace('https://live.mypromises.xyz/j/'+legacy[1].toUpperCase())
  },[])
  const [selected, setSelected] = useState(0);
  const [praying, setPraying] = useState(false);
  const moment = reflections[selected];
  return (
    <section id="check-in" className={s.sample} aria-labelledby="check-in-title">
      <div className={s.picker}>
        <h2 id="check-in-title">How are you<br />feeling today?</h2>
        <p>Try a check-in. Choose a feeling to see a verse and a prayer from Promises.</p>
        <div className={s.options} role="group" aria-label="Choose a feeling">
          {reflections.map(({ face, label }, i) => (
            <button key={label} type="button" aria-pressed={selected === i} onClick={() => {
              setSelected(i);
              setPraying(false);
            }}>
              {face}{label}
            </button>
          ))}
        </div>
        <small className="flex items-center gap-2"><Mark name="LockKeyhole" />Your choice stays on this page.</small>
      </div>
      <div className={s.reading}>
        <div aria-live="polite" aria-atomic="true">
          <div className="flex items-center gap-2"><Mark name={praying ? 'Heart' : 'BookOpen'} />
            {praying ? 'A prayer for this moment' : moment.ref + ' · WEB'}
          </div>
          <blockquote>{praying ? moment.prayer : moment.verse}</blockquote>
        </div>
        <Button label={praying ? 'Return to Scripture' : 'Pray with this verse'} className={s.prayerButton}
          endContent={<Mark name="ArrowRight" />} onClick={() => setPraying(!praying)} />
      </div>
    </section>
  );
}
