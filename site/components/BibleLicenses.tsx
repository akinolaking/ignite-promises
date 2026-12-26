import {bibleLicenseRows} from '../../modules/scripture/editions.mjs';
export default function BibleLicenses(){return <section id="bible-translations">
 <h2>Bible translations</h2>
 {bibleLicenseRows.map((row:string|{heading:string},i:number)=>typeof row==='string'?<p key={i}>{row.split(/(https:\/\/[^\s]+)/g).map((part,j)=>part.startsWith('https://')?<a key={j} href={part}>{part}</a>:part)}</p>:<h3 key={i}>{row.heading}</h3>)}
 </section>}
