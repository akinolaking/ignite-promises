import { request } from './request.mjs';

const WEBUS=206, NKJV=114;
// Explicit approval must reflect the organisation's accepted Bible-specific
// licence, not simply the existence of an app key or a public catalogue hit.
// These gates are never enabled automatically by an app becoming free.
function approval(id,env){
  return env.PROMISES_SCRIPTURE_V2==='true'&&env.YVP_FREE_APP_APPROVED==='true'&&
    typeof env.YVP_APPROVED_BIBLE_IDS==='string'&&env.YVP_APPROVED_BIBLE_IDS.split(',').map(v=>v.trim()).includes(String(id));
}
const validUSFM=/^(?:GEN|EXO|LEV|NUM|DEU|JOS|JDG|RUT|1SA|2SA|1KI|2KI|1CH|2CH|EZR|NEH|EST|JOB|PSA|PRO|ECC|SNG|ISA|JER|LAM|EZK|DAN|HOS|JOL|AMO|OBA|JON|MIC|NAM|HAB|ZEP|HAG|ZEC|MAL|MAT|MRK|LUK|JHN|ACT|ROM|1CO|2CO|GAL|EPH|PHP|COL|1TH|2TH|1TI|2TI|TIT|PHM|HEB|JAS|1PE|2PE|1JN|2JN|3JN|JUD|REV)\.[1-9]\d{0,2}(?:\.[1-9]\d{0,2}(?:-[1-9]\d{0,2})?)?$/;
export async function passage(usfm,env=process.env) {
  const key = env.YVP_APP_KEY;
  if (env.VERCEL && env.YVP_COMMERCIAL_APPROVED !== 'true' && !approval(WEBUS,env)) return 'missing_config';
  if (!key) return 'missing_config';
  const payload = await request('youversion.passage', 'https://api.youversion.com/v1/bibles/206/passages/' + encodeURIComponent(usfm) + '?format=text', {
    headers: { 'x-yvp-app-key': key }
  });
  if (payload.id !== usfm || typeof payload.content !== 'string' || !payload.content.trim()) return null;
  return {
    verse: payload.content, version: 'WEBUS',
    attribution: 'World English Bible, American English Edition · Public Domain · YouVersion'
  };
}

// Display-only online lookup. The app may not persist, export, rebroadcast or
// train from this response. No protected edition is included in offline packs.
// Both the publisher entitlement and actual API access must be confirmed.
export async function licensedPassage(edition,usfm,env=process.env){
  if(edition!=='NKJV'||typeof usfm!=='string'||!validUSFM.test(usfm))return null;
  const range=/\.(\d+)-(\d+)$/.exec(usfm);if(range&&Number(range[2])<Number(range[1]))return null;
  const key=env.YVP_APP_KEY;
  if(!key||!approval(NKJV,env))return 'missing_config';
  const headers={'x-yvp-app-key':key};
  const bible=await request('youversion.bible','https://api.youversion.com/v1/bibles/114',{headers});
  if(Number(bible?.id)!==NKJV||bible.localized_abbreviation!=='NKJV'||typeof bible.copyright!=='string'||!bible.copyright.trim()||bible.copyright.length>4000)return null;
  const payload=await request('youversion.passage','https://api.youversion.com/v1/bibles/114/passages/'+encodeURIComponent(usfm)+'?format=text',{headers});
  if(payload?.id!==usfm||typeof payload.content!=='string'||!payload.content.trim()||payload.content.length>65000||typeof payload.reference!=='string'||!payload.reference.trim()||payload.reference.length>200)return null;
  return {version:'NKJV',reference:payload.reference,id:usfm,verse:payload.content,attribution:bible.copyright+' · YouVersion',offline:false,shareAllowed:false,presentationAllowed:false};
}

// Read-only app-specific catalogue capability check. The metadata endpoint is
// documented to return 403 when this App Key lacks edition entitlement. It
// retrieves no Bible text and does not prove offline or sharing rights.
export async function entitlementStatus(edition,env=process.env){
  if(edition!=='NKJV')return null;
  const staging=env.VERCEL_ENV==='preview'||(env.VERCEL_ENV==='production'&&env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app');
  const key=env.YVP_APP_KEY;
  if(!staging||env.PROMISES_SCRIPTURE_ENTITLEMENT_CHECK!=='true'||!key)return 'missing_config';
  try{
    const bible=await request('youversion.bible','https://api.youversion.com/v1/bibles/114',{headers:{'x-yvp-app-key':key}});
    if(Number(bible?.id)!==NKJV||bible.localized_abbreviation!=='NKJV')throw Error('Unexpected Bible metadata');
    return {edition:'NKJV',available:true};
  }catch(error){
    if(error?.status===403||error?.status===404)return {edition:'NKJV',available:false};
    throw Error('Edition entitlement could not be determined');
  }
}

// Production-readable capability only after the separate, verified free-app
// display approval is configured and the app-specific provider metadata agrees.
export async function approvedOnlineEdition(edition,env=process.env){
  if(edition!=='NKJV')return null;
  const key=env.YVP_APP_KEY;
  if(!key||!approval(NKJV,env))return {edition:'NKJV',available:false,onlineOnly:true};
  try{
    const bible=await request('youversion.bible','https://api.youversion.com/v1/bibles/114',{headers:{'x-yvp-app-key':key}});
    if(Number(bible?.id)!==NKJV||bible.localized_abbreviation!=='NKJV'||typeof bible.copyright!=='string'||!bible.copyright.trim())throw Error('Unexpected Bible metadata');
    return {edition:'NKJV',available:true,onlineOnly:true};
  }catch(error){
    if(error?.status===403||error?.status===404)return {edition:'NKJV',available:false,onlineOnly:true};
    throw Error('Edition access could not be determined');
  }
}
