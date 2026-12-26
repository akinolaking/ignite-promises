import { endpoint, readBody } from '../../shared/http.mjs';
import { bad, Problem } from '../../shared/errors.mjs';

export function journeyRoutes({ service, authenticate, syncFirstName, syncCountry }) {
  return {
    me: endpoint(['GET', 'PUT'], async req => {
      const principal = await authenticate(req.headers, req.method === 'GET');
      if (req.method === 'GET') {
        const { params, headers } = req;
        for (const [key, value] of params) {
          if (!['access', 'export', 'before'].includes(key) || params.getAll(key).length !== 1 ||
              (key !== 'before' && value !== '1')) bad('Invalid history request');
        }
        if (params.has('access') && params.size !== 1) bad('Invalid access request');
        return service.get(principal, {
          accessOnly: params.has('access'), exporting: params.has('export'),
          before: params.get('before'), timeZone: headers['x-time-zone']
        });
      }
      const { profile,repairName } = readBody(req, ['profile','repairName']);
      if (repairName!==undefined) {
        if(repairName!==true||profile!==undefined||!syncFirstName)bad('Name repair is unavailable.');
        const stored=await service.identityProfile(principal.userId);
        if(typeof stored.name==='string'&&stored.name.trim())await syncFirstName(req.headers,principal.userId,stored.name.trim(),true);
        return {profile:stored};
      }
      if (profile && Object.hasOwn(profile,'country') && !syncCountry)
        bad('Country settings are not yet available.');
      const saved = await service.update(principal.userId, profile);
      // The profile write is idempotent. If Clerk is unavailable, do not
      // acknowledge both stores as synced; re-saving retries the same patch.
      async function reconcile(field,write,expected,normalise=v=>v) {
        const live=await service.identityProfile(principal.userId);
        if(normalise(live[field])!==expected)
          throw new Problem(409,'Profile changed on another device. Reload and try again.');
        await write(req.headers,principal.userId,expected);
        const current=normalise((await service.identityProfile(principal.userId))[field]);
        if(current!==expected) {
          // A concurrent edit after our read may have won in Neon. Reconcile
          // Clerk to the current source once rather than reporting a stale
          // provider value as saved. Cross-provider commits cannot be atomic.
          if(field==='country'&&current!==undefined||field==='name'&&current)
            await write(req.headers,principal.userId,current);
          throw new Problem(409,'Profile changed on another device. Reload and try again.');
        }
      }
      if (syncFirstName && typeof profile?.name === 'string' && profile.name.trim()) {
        await reconcile('name',syncFirstName,profile.name.trim(),v=>typeof v==='string'?v.trim():'');
      }
      if (syncCountry && Object.hasOwn(profile,'country'))
        await reconcile('country',syncCountry,profile.country);
      return saved;
    }),
    entries: endpoint(['POST', 'DELETE'], async req => {
      const principal = await authenticate(req.headers, req.method === 'POST');
      if (req.method === 'DELETE') return service.clear(principal.userId);
      const body = readBody(req, ['moodId', 'day', 'ref', 'reflection', 'context', 'expectedRevision']);
      return service.save(principal, body, req.headers['x-time-zone']);
    })
  };
}

export function spiritualRoutes({service,authenticate,requireConsent,enabled=false}){
  return {spiritualState:endpoint(['GET','POST','DELETE'],async req=>{
    const {userId}=await authenticate(req.headers,false);
    if(req.method==='DELETE')return service.revoke(userId);
    if(!enabled)throw new Problem(404,'Private activity sync is not available.');
    if(requireConsent)await requireConsent(userId);
    if(req.method==='GET')return service.load(userId);
    return service.save(userId,readBody(req,['expectedRevision','data']));
  })};
}
