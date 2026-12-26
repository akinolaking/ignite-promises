import {androidBuild,androidDownload,androidVersion,androidSize,androidSha,previousBuilds,iosDownload} from './release';

export const questions=[
 ['What happens after I check in?','Choose a feeling, type a few words or speak. You can change the suggested feelings before you continue. Promises offers a Bible passage, a prayer you can edit and an instrumental music queue.'],
 ['How does Today work?','A new devotional opens each morning. Swipe through the readings you missed since Friday, read the full Scripture and finish with a prayer. Save a reading in Journey under From Today.'],
 ['Can I look back at earlier days?','Save a check-in to Journey and add a reflection if you like. The Today screen shows your last seven or 30 days. You can turn off the recap in your reading and display settings.'],
 ['Can I listen without another music app?','Yes. Play instrumental music in Promises, choose a song or listen to a queue of up to 15 minutes. You can also pick an audio file from your phone for private listening.'],
 ['Can I pray with someone else?','Go live and invite people to join through a link or a QR code. You can share a Promises instrumental with the gathering. Music you choose from your phone stays private.'],
 ['What can I do offline?','Sign in and set up your account while connected. You can then use downloaded readings and music, and keep a draft on your phone if offline drafts are enabled. Reconnect to save it to Journey or join a live gathering.'],
 ['Is Promises free?','Yes. Promises is free to use.'],
 ['How do I update the app?','Use the official download page and its release instructions. Keep the existing app installed to retain local data.'],
 ['Who can use Promises?','Promises is for people aged 16 and over. Contacting a minister requires confirmation that you are at least 18.']
];
export function Faq({compact=false}:{compact?:boolean}){return <div className="faq">{(compact?questions.slice(-3):questions).map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>}
export function Wordmark({href='/'}:{href?:string}){return <a className="brand" href={href} aria-label="Promises home"><img src="/brand.svg" width="35" height="35" alt=""/>Promises</a>}
export function PublicFooter({compact=false}:{compact?:boolean}){return <footer className="footer">
  {!compact&&<div className="footer-help" id="questions"><details><summary>Questions about Promises</summary><Faq compact/><p><a href="/help">More help and FAQs ↗</a></p></details></div>}
  <div className="footer-row"><Wordmark/><nav aria-label="Footer">
  <a href="/about">About</a><a href="/help">Help</a><a href="/download">Download</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/accessibility">Accessibility</a><a href="/safeguarding">Safeguarding</a><a href="/bible-licensing">Bible licensing</a>
  </nav><small>© Promises</small></div></footer>}
export function DownloadDetails(){return <div className="release-details">
  <p className="eyebrow">Official Android release</p>
  <h2>Promises {androidVersion} · Build {androidBuild}</h2><p>Approx. {androidSize}. Free to use.</p>
  <p><a className="button primary" href={androidDownload}>Download Android APK <span aria-hidden="true">↓</span></a></p>
  <p>Keep your existing Promises app installed when updating. Uninstalling can erase local data. Android may ask you to allow installation from your browser. Only use the official download, and turn that permission off again after installing.</p>
  <details><summary>Verify the signed download (SHA-256)</summary><p className="checksum">{androidSha}</p><a href={androidDownload+'.sha256'}>Download checksum file</a></details>
  <h3>Previous releases</h3><p>These remain available for compatibility. Use the current release for new installations.</p>
  <ul>{previousBuilds.map(n=><li key={n}><a href={'/downloads/Promises-1.0.0-'+n+'.apk'}>Build {n}</a></li>)}</ul>
  {iosDownload?<p><a href={iosDownload}>Get Promises for iPhone</a></p>:<p>iPhone availability to be announced.</p>}
  </div>}
