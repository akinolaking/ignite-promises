import type { ReactNode } from 'react';
import { Mark, PlayerArt, reflections } from './illustrations';
import s from '../../app/landing.module.css';

function Handset({ children, player = false }: { children: ReactNode; player?: boolean }) {
  return (
    <div className={player ? s.musicPhone : s.homePhone}>
      <div className={s.shell}>
        <div className={s.glass}>
          <div className={s.status}>
            9:41
            <span className={s.island} />
            <svg viewBox="0 0 67 14" fill="currentColor">
              <rect y="8" width="3" height="5" rx="1" />
              <rect x="5" y="6" width="3" height="7" rx="1" />
              <rect x="10" y="3" width="3" height="10" rx="1" />
              <rect x="15" y="1" width="3" height="12" rx="1" />
              <path d="M23 4 Q31-3 39 4L37 6Q31 1 25 6ZM26 7Q31 3 36 7L34 9Q31 6 28 9ZM29 10Q31 8 33 10L31 13Z" />
              <rect x="44" y="2" width="20" height="10" rx="3" fill="none" stroke="currentColor" />
              <rect x="45.5" y="3.5" width="17" height="7" rx="1.5" />
              <path d="M66 5v4" stroke="currentColor" />
            </svg>
          </div>
          {children}
          <div className={s.handle} />
        </div>
      </div>
    </div>
  );
}

function Today() {
  return (
    <Handset>
      <div className={s.today}>
        <div className={s.greeting}>
          <div>Thursday, 24 December<strong>Good morning, Grace</strong></div>
          <div className={s.avatar}>G<span><Mark name="Pencil" /></span></div>
        </div>
        <div className={s.checkTitle}>How are you feeling?<span>Check in <Mark name="ChevronRight" /></span></div>
        <div className={s.feelings}>
          {reflections.map(({ label, face }) => <div key={label}>{face}{label}</div>)}
        </div>
        <div className={s.recap}>
          <div className={s.recapTop}>Your feelings<span><i>7 days</i>30 days</span></div>
          <div>No check-ins in the last 7 days.</div>
          <div className={s.week}>
            {['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'].map(day => <div key={day}><i>–</i>{day}</div>)}
          </div>
          <div className={s.recapFoot}><span />Start a check-in <Mark name="ArrowRight" /></div>
        </div>
        <div className={s.activities}>
          <span><Mark name="Headphones" />Music</span>
          <span><Mark name="Radio" />Go live</span>
          <span><Mark name="BookHeart" />Pray</span>
        </div>
        <div className={s.promise}>
          <div><Mark name="BookOpen" />Today’s promise<Mark name="Bookmark" /></div>
          <p>When I am afraid, I will put my trust in you.</p>
          <div>Psalm 56:3<span>Read &amp; pray</span><Mark name="ArrowRight" /></div>
        </div>
        <div className={s.checkTitle}>Today so far<span>Open journey <Mark name="ChevronRight" /></span></div>
      </div>
      <div className={s.tabBar}>
        <span><Mark name="House" />Today</span>
        <span><Mark name="BookOpen" />Bible</span>
        <span><Mark name="NotebookPen" />Journey</span>
        <span><Mark name="UserRound" />You</span>
      </div>
    </Handset>
  );
}

function Listening() {
  return (
    <Handset player>
      <div className={s.landscape}><PlayerArt /></div>
      <div className={s.playerTop}><Mark name="ChevronDown" />Listen<Mark name="ListMusic" /></div>
      <div className={s.track}>
        <div>In the quiet</div>
        Promises · Instrumental
        <div className={s.progress} />
        <div className={s.times}><span>0:00</span><span>2:14</span></div>
        <div className={s.controls}>
          <Mark name="SkipBack" /><span><Mark name="Play" /></span><Mark name="SkipForward" />
        </div>
        <div className={s.live}><Mark name="Radio" />Go Live</div>
        <div className={s.reader}><Mark name="BookOpen" />Read Psalm 46<Mark name="ChevronRight" /></div>
        <div className={s.extras}><Mark name="Heart" />Pray <Mark name="Bookmark" />Make a card</div>
      </div>
    </Handset>
  );
}

export default function Handsets() {
  return (
    <div className={s.phones} role="img" aria-label="The Promises Today screen with five feeling choices, a weekly recap and Psalm 56. Beside it, the in-app player shows In the quiet.">
      <div aria-hidden="true">
        <Listening />
        <Today />
      </div>
    </div>
  );
}
