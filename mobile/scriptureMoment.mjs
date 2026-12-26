import {books,bookCodes,editions,defaultEdition,validEdition,displayChapterRows,passage,verseRef} from '../modules/scripture/index.mjs';
const sourceLinks={BSB:'https://berean.bible/',WEB:'https://ebible.org/webu/',LSV:'https://www.lsvbible.com/',FBV:'https://www.freebibleversion.org/'};
export const offlineEditions=Object.keys(editions);
export const offlineLabels=Object.fromEntries(Object.entries(editions).map(([id,e])=>[id,e.name]));
export {defaultEdition,validEdition};
export function mediaReference(media,edition){
  const match=/^([A-Z0-9]{3})\.(\d{1,3})$/.exec(media?.chapter||''),v=/:(\d{1,3})$/.exec(media?.ref||'');
  if(!match||!v)return null;
  const book=match[1],chapter=Number(match[2]),start=Number(v[1]);
  return verseRef(edition,[bookCodes.indexOf(book),chapter-1,start]);
}
export function resolveScripture(media,edition=defaultEdition,revision){
  if(!media||!validEdition(edition))return media;
  if(revision&&revision!==editions[edition].revision)return {...media,scriptureUnavailable:'Saved '+edition+' revision is unavailable. Showing the original catalogue WEB text.'};
  const ref=mediaReference(media,edition),result=ref&&passage(edition,{book:ref.book,chapter:ref.chapter,start:ref.verse});
  if(!result)return {...media,scriptureUnavailable:'This verse is not present in '+edition+'. Showing the original catalogue WEB text.'};
  // Preserve authored recommendation/prayer and reference. Only replace the
  // verse from a pinned, distributable source pack, with its actual identity.
  return {...media,verse:result.text,version:edition,editionName:editions[edition].name,attribution:result.attribution,
    scriptureEdition:edition,scriptureRevision:editions[edition].revision,bibleUrl:sourceLinks[edition]};
}
export function localEditionChapter(media){
  if(!validEdition(media?.scriptureEdition)||media.scriptureRevision!==editions[media.scriptureEdition].revision)return null;
  const ref=mediaReference(media,media.scriptureEdition);if(!ref)return null;
  const index=bookCodes.indexOf(ref.book),rows=displayChapterRows(ref.edition,[index,ref.chapter-1]);
  if(!rows.length)return null;
  return {title:books[index]+' '+ref.chapter,ref:media.ref,version:ref.edition,attribution:editions[ref.edition].attribution,
    rows,text:rows.map(([n,text])=>n+' '+(text||'[Not printed in this edition.]')).join('\n\n')};
}
