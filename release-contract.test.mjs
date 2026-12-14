import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contract} from './scripts/contracts.mjs';
const read=p=>readFileSync(p,'utf8');
const api=contract();
test('actions have exact payload alternatives and scoped security',()=>{
  for(const route of ['partners','account','operations','ministry','cockpit','live']){
    const op=api.paths['/v1/'+route].post;
    const list=op.requestBody.content['application/json'].schema.oneOf;
    assert.ok(list.length>=4);
    assert.equal(new Set(list.map(spec=>spec.title)).size,list.length);
    assert.ok(op.responses[409]&&op.responses[429]);
    if(route!=='live')assert.deepEqual(op.security,[{member:[]}]);
    for(const spec of list){
      assert.equal(spec.additionalProperties,false);
      assert.equal(spec.properties.action.const,spec.title);
      assert.ok(spec.required.every(k=>Object.hasOwn(spec.properties,k)));
    }
  }
  const entries=api.paths['/v1/entries'].post.requestBody.content['application/json'].schema;
  assert.match('new',new RegExp(entries.properties.expectedRevision.pattern));
});
test('consent, privacy and release links stay aligned',()=>{
  const settings=JSON.parse(read('vercel.json'));
  const page=read('web/operations-notices.html');
  const version=read('server/modules/operations/service.mjs').match(/const version='([^']+)'/)[1];
  assert.ok(page.includes('Version '+version));
  assert.match(settings.headers.find(x=>x.source==='/web/operations-notices.html').headers[0].value,/no-store/);
  for(const section of ['terms','privacy','deletion','ai','providers'])assert.ok(page.includes('id="'+section+'"'));
  for (const site of [page,read('Website.html')])assert.match(site,/mailto:onenetservers@gmail\.com/);
});
