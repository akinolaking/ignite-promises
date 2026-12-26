import '@fontsource/fraunces/latin-400-italic.css';
import Handsets from '../components/landing/Handsets';
import Sample from '../components/landing/Sample';
import { Mark } from '../components/landing/illustrations';
import s from './landing.module.css';
import androidRelease from '../../releases/android/current.json';
const androidBuild=androidRelease.versionCode;
const androidDownload='/downloads/Promises-1.0.0-'+androidBuild+'.apk';

function secureLink(raw: string | undefined) {
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
}

const stores = [
  { name: 'Android', url: androidDownload },
  { name: 'iPhone', url: secureLink(process.env.NEXT_PUBLIC_IOS_URL) },
];
const available = stores.some(item => item.url);

const questions = [
  ['What happens after I check in?', 'Choose a feeling, type a few words or speak. You can change the suggested feelings before you continue. Promises offers a Bible passage, a prayer you can edit and an instrumental music queue.'],
  ['How does Today work?', 'A new devotional opens each morning. Swipe through the readings you missed since Friday, read the full scripture and finish with a prayer. Save a reading in Journey under From Today.'],
  ['Can I look back at earlier days?', 'Save a check-in to Journey and add a reflection if you like. The Today screen shows your last seven or 30 days. You can turn off the recap in your reading and display settings.'],
  ['Can I listen without another music app?', 'Yes. Play instrumental music in Promises, choose a song or listen to a queue of up to 15 minutes. You can also pick an audio file from your phone for private listening.'],
  ['Can I pray with someone else?', 'Go live and invite people to join through a link or a QR code. You can share a Promises instrumental with the gathering. Music you choose from your phone stays private.'],
  ['What can I do offline?', 'Sign in and set up your account while connected. You can then use downloaded readings and music, and keep a draft on your phone if offline drafts are enabled. Reconnect to save it to Journey or join a live gathering.'],
];

function Wordmark() {
  return <a href="#top" aria-label="Promises home" className={s.brand}>
    <img src="/brand.svg" width="42" height="42" alt="" />Promises
  </a>;
}

function Hills() {
  return (
    <svg className={s.hills} viewBox="0 0 1600 320" preserveAspectRatio="none" aria-hidden="true">
      <path fill="#c6c4ee" d="M0 88 96 109 155 138 234 144 348 179 417 187 564 146 690 132 756 148 894 183 1097 193 1296 165 1418 144 1558 89 1600 79V320H0Z" />
      <path fill="#aeafe9" d="M0 91 68 108 125 136 175 146 226 157 269 170 345 173 382 184 498 202 653 226 948 221 1121 205 1260 170 1371 139 1410 119 1452 112 1510 95 1561 70 1600 62V320H0Z" />
      <path fill="#939adf" d="M0 138 63 171 109 184 169 190 267 211 354 220 536 253 781 273 958 259 1113 227 1145 218 1227 207 1313 181 1377 176 1490 140 1557 108 1600 101V320H0Z" />
      <path fill="#7a83d0" d="M0 165 69 186 111 210 140 212 199 227 223 231 327 245 445 272 543 279 625 294 849 308 1179 252 1331 232 1437 200 1482 195 1579 155 1600 153V320H0Z" />
      <path fill="#5e68bd" d="M0 213 78 237 141 250 252 279 316 294 417 308 500 320H0ZM810 320 1007 304 1211 263 1365 241 1494 218 1600 189V320Z" />
    </svg>
  );
}

export default function Home() {
  return (
    <div className={s.page} id="top">
      <a className={s.skip} href="#main">Skip to content</a>
      <div className={s.sky}>
        <Hills />
        <header className={s.header}>
          <Wordmark />
          <nav className={s.nav} aria-label="Main">
            <a href="#check-in">Inside Promises</a>
            <a href="#questions">FAQs</a>
            <a href="/privacy">Privacy</a>
          </nav>
          <a className={s.get} href="#app">{available ? 'Get the app' : 'App availability'}<Mark name="ArrowDown" /></a>
        </header>
        <section id="main" className={s.hero} aria-label="Promises mobile app">
          <div className={s.intro}>
            <h1>Bring your day<br /><em>to God.</em></h1>
            <p>Tell Promises how you feel. Find a Bible verse, a prayer and music for this moment.</p>
            <a className={s.start} href="#check-in">Try a check-in <Mark name="ArrowDown" /></a>
          </div>
          <Handsets />
        </section>
      </div>
      <main>
        <Sample />
        <section id="questions" aria-label="Frequently asked questions" className={s.questions}>
          <h2>Questions<br />about Promises</h2>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}<Mark name="Plus" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section id="app" className={s.download}>
          <img src="/icon.png" width="76" height="76" alt="" />
          <h2>{available ? 'Get Promises' : 'Promises for your phone'}</h2>
          <p>Build {androidBuild} includes {androidBuild>=23?"renewed daily readings, Bible preferences and prayer support.":"Today, with a daily reading, reflection and prayer."} You must be 16 or older to join.</p>
          <div className="flex flex-wrap justify-center gap-3">
            {stores.map(({ name, url }) => url ?
              <a key={name} href={url}>{name === "Android" && url.endsWith(".apk") ? "Download Android APK · "+androidBuild : "Get Promises for " + name} <Mark name="ArrowUpRight" /></a> :
              <span key={name}>{name} · Coming soon</span>
            )}
          </div>
          <div className={s.releaseNotes}>
            <p>{androidBuild===23?"For new installations and updates from Build 22. Keep your app installed to retain local data.":androidBuild===22?"For new installations and updates from Build 21. If you use Build 18 or the earlier Build 19, keep your app installed. Uninstalling can erase local data.":"For new installations and Build 19 with Explore faith on the dashboard. If you use Build 18 or the earlier Build 19, keep your app installed. Uninstalling can erase local data."}</p>
            <div>
              <a href={androidDownload+".sha256"}>Verify Build {androidBuild} (SHA-256)</a>
              {androidBuild>=23&&<a href="/downloads/Promises-1.0.0-22.apk">Previous release · Build 22</a>}
              {androidBuild>=22&&<a href="/downloads/Promises-1.0.0-21.apk">Previous release · Build 21</a>}
              <a href="/downloads/Promises-1.0.0-18.apk">Previous release · Build 18</a>
            </div>
          </div>
        </section>
      </main>
      <footer className={s.footer}>
        <Wordmark />
        <nav className="flex flex-wrap items-center gap-6" aria-label="Footer">
          <a href="#questions">FAQs</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a>
          <a href="#top" aria-label="Back to top"><Mark name="ArrowUp" /></a>
        </nav>
      </footer>
    </div>
  );
}
