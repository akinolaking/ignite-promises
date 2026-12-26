import {books,bookCodes,chapterCount} from '../modules/scripture/index.mjs';
// The public registry supplies book/chapter navigation, not NKJV text. Only
// well-formed explicit references leave the device; no notes or search prose.
export function parseOnlineReference(term){
  if(typeof term!=='string'||term.length>100)return null;
  const match=/^(.+?)\s+(\d{1,3})(?::(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?)?$/.exec(term.trim().toLowerCase().replace(/^psalm /,'psalms '));
  if(!match)return null;
  const b=books.findIndex(name=>name.toLowerCase()===match[1]),c=Number(match[2]),start=match[3]?Number(match[3]):0,end=match[4]?Number(match[4]):0;
  if(b<0||c<1||c>chapterCount('WEB',b)||match[3]&&start<1||start>176||match[4]&&(!end||end<start||end>176))return null;
  return {position:[b,c-1,start||1],id:bookCodes[b]+'.'+c+(start?'.'+start:'')+(end?'-'+end:'')};
}
export const approvedOnlineResponse=value=>value?.edition==='NKJV'&&value.available===true&&value.onlineOnly===true;
export function validOnlinePassage(value,id){
  if(value?.id!==id||value.version!=='NKJV'||value.offline!==false||value.shareAllowed!==false||value.presentationAllowed!==false||
    typeof value.reference!=='string'||!value.reference.trim()||value.reference.length>200||typeof value.verse!=='string'||!value.verse.trim()||value.verse.length>65000||typeof value.attribution!=='string'||!value.attribution.trim()||value.attribution.length>4200)return null;
  return {reference:value.reference,text:value.verse,attribution:value.attribution,id};
}
