import { bad, Problem } from '../../shared/errors.mjs';

// Each provider can fail independently. The catalogue remains available offline.
async function available(load, required) {
  try {
    const data = await load();
    if (data === 'missing_config') return { outcome: 'missing_config' };
    if (!required.every(field => typeof data?.[field] === 'string' && data[field].trim())) {
      return { outcome: 'no_match' };
    }
    return { outcome: 'ok', data };
  } catch {
    return { outcome: 'unavailable' };
  }
}

export function mediaService({ readings, localMedia, providers, report, policy, chapterText }) {
  return {
    chapter(key, principal) {
      if (!principal?.userId) throw new Problem(401, 'Sign in to read a chapter');
      const reading = readings.find(row => row.key === key);
      if (!reading) bad('Choose a known theme');
      const chapter = chapterText(reading);
      if (!chapter) throw new Problem(404, 'Chapter unavailable');
      return chapter;
    },
    async entitlement(edition,principal){
      if(!principal?.userId)throw new Problem(401,'Sign in to check Scripture availability');
      if(edition!=='NKJV')bad('Choose an edition');
      if(principal.proEnabled!==false||typeof providers.entitlementStatus!=='function')throw new Problem(404,'Edition check unavailable');
      const result=await providers.entitlementStatus(edition);
      if(result?.edition!=='NKJV'||typeof result.available!=='boolean')throw new Problem(404,'Edition check unavailable');
      return {edition:'NKJV',available:result.available};
    },
    async onlineAccess(edition,principal){
      if(!principal?.userId)throw new Problem(401,'Sign in to check Scripture availability');
      if(edition!=='NKJV')bad('Choose an edition');
      const unavailable={edition:'NKJV',available:false,onlineOnly:true};
      if(principal.proEnabled!==false||typeof providers.approvedOnlineEdition!=='function')return unavailable;
      if(policy){let allowed;try{allowed=await policy();}catch{}if(allowed?.scripture!==true)return unavailable;}
      const result=await providers.approvedOnlineEdition(edition);
      if(result?.edition!=='NKJV'||typeof result.available!=='boolean')throw new Problem(503,'Edition access could not be determined');
      return {edition:'NKJV',available:result.available,onlineOnly:true};
    },
    async online(edition,reference,principal){
      if(!principal?.userId)throw new Problem(401,'Sign in to read Scripture');
      if(edition!=='NKJV'||typeof reference!=='string'||reference.length>18||!(/^[A-Z0-9]{3}\.[1-9]\d{0,2}(?:\.[1-9]\d{0,2}(?:-[1-9]\d{0,2})?)?$/).test(reference))bad('Choose an edition and verse reference');
      // This endpoint is intended exclusively for the approved free app.
      if(principal.proEnabled!==false||typeof providers.licensedPassage!=='function')throw new Problem(404,'Edition unavailable');
      if(policy){let allowed;try{allowed=await policy();}catch{}if(allowed?.scripture!==true)throw new Problem(404,'Edition unavailable');}
      const result=await available(()=>providers.licensedPassage(edition,reference),['version','reference','id','verse','attribution']);
      if(result.outcome!=='ok')throw new Problem(404,'Edition unavailable');
      // Never relay an unexpected edition or provider-injected permissions.
      const {version,id,reference:ref,verse,attribution}=result.data;
      if(version!==edition||id!==reference)throw new Problem(404,'Edition unavailable');
      return {version,id,reference:ref,verse,attribution,offline:false,shareAllowed:false,presentationAllowed:false};
    },
    async resolve(key) {
      const reading = readings.find(row => row.key === key);
      if (!reading) bad('Choose a known theme');
      const local = localMedia(reading);
      const { chapter, ref, trackId, song, artist } = reading;
      const usfm = chapter + '.' + ref.split(':').pop();
      let allowed = { scripture: true, music: true };
      if (policy) {
        try { allowed = await policy(); }
        catch { allowed = null; }
      }
      // Public catalogue metadata only. No request, session, mood or free text
      // crosses either provider interface.
      const [scripture, music] = await Promise.all([
        allowed?.scripture === true
          ? available(() => providers.passage(usfm), ['verse', 'version', 'attribution'])
          : { outcome: 'disabled' },
        allowed?.music === true
          ? available(() => providers.track({ trackId, song, artist }), ['song', 'artist', 'spotifyUrl'])
          : { outcome: 'disabled' }
      ]);
      report(scripture.outcome, music.outcome);
      const passage = scripture.data;
      const track = music.data;
      return {
        sources: {
          scripture: passage ? 'youversion' : 'catalogue',
          music: track ? 'spotify' : 'catalogue'
        },
        bibleUrl: local.bibleUrl, ref,
        verse: passage?.verse ?? local.verse,
        version: passage?.version ?? local.version,
        attribution: passage?.attribution ?? local.attribution,
        song: track?.song ?? local.song,
        artist: track?.artist ?? local.artist,
        spotifyUrl: track?.spotifyUrl ?? local.spotifyUrl,
        ...(Number.isSafeInteger(track?.durationMs) && track.durationMs>0 ? {durationMs:track.durationMs} : {})
      };
    }
  };
}
