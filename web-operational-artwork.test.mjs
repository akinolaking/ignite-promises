import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const text=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('operational artwork uses only bundled local WebP assets under the public gate',()=>{
 const helper=text('./site/components/OperationalArtwork.tsx');
 assert.match(helper,/NEXT_PUBLIC_PROMISES_ARTWORK_V5==='true'/);
 assert.match(helper,/src=\{'\/artwork\/'\+id\+'\.webp'\}/);
 assert.match(helper,/alt="" aria-hidden="true"/);
 const ids=helper.match(/export type OperationalArt=(.*)/)[1].match(/'([^']+)'/g).map(s=>s.slice(1,-1));
 for(const id of ids){
  const bytes=readFileSync(new URL('./site/public/artwork/'+id+'.webp',import.meta.url));
  assert.equal(bytes.subarray(0,4).toString(),'RIFF',id);assert.equal(bytes.subarray(8,12).toString(),'WEBP',id);
 }
});
test('confirmed-empty and filtered-empty operational paths retain data and authorization boundaries',()=>{
 const feedback=text('./site/app/cockpit/Feedback.tsx'),member=text('./site/app/cockpit/Members.tsx');
 assert.match(feedback,/setLoaded\(true\)/);assert.match(feedback,/!rows.length&&!problem/);assert.match(feedback,/ops-search-empty/);assert.match(feedback,/ops-feedback/);
 assert.match(member,/data&&!busy&&!error&&!data.users.length/);
 const prayer=text('./site/app/cockpit/PrayerBoard.tsx');assert.match(prayer,/data&&!busy&&!error&&data\[tab\].length===0/);
 const shared=text('./site/components/StaffAccess.tsx');assert.match(shared,/area==='console'\?children\(ctx\):<StaffVerification/);
 const faith=text('./site/components/FaithEditorial.tsx');assert.match(faith,/item\.metadata\.cover\?<img src=\{item\.metadata\.cover\}/);assert.match(faith,/faith-cover-default/);
 const overview=text('./site/app/cockpit/Overview.tsx');assert.match(overview,/if\(!Array.isArray\(rows\)\)return <Empty>Service health records unavailable/);
 assert.match(overview,/work.every\(\(\[, , n\]\)=>n===0\)/);
});
test('web room art is neutral unless real scheduling or ending is known; invite stays current-origin',()=>{
 const room=text('./site/app/console/Room.tsx'),lobby=text('./site/app/console/page.tsx'),join=text('./site/app/join/page.tsx');
 assert.match(room,/room.scheduled\?'room-lobby':'gathering-sunset'/);
 assert.match(room,/location.origin:''\)\+'\/j\/'\+code/);
 assert.doesNotMatch(room,/https:\/\/live\.mypromises\.xyz/);
 assert.match(lobby,/row.endedAt&&<OperationalArtwork id="room-ended"/);
 assert.match(join,/ignitepromises:\/\/live\/'\+code/);assert.match(join,/gathering-sunset/);
 assert.match(room,/\(host\|\|role\.mayEnd\)&&/);assert.match(room,/\(host\|\|role\.mayCue\)&&/);
});
