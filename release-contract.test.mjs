import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contract} from './scripts/contracts.mjs';
const read=p=>readFileSync(p,'utf8');
const api=contract();
test('actions have exact payload alternatives and scoped security',()=>{
  for(const route of ['partners','account','operations','ministry','cockpit','live','reviews']){
    const op=api.paths['/v1/'+route].post;
    const list=op.requestBody.content['application/json'].schema.oneOf;
    assert.ok(list.length>=(route==='reviews'?3:4));
    assert.equal(new Set(list.map(spec=>spec.title)).size,list.length);
    assert.ok(op.responses[409]&&op.responses[429]);
    if(route!=='live')assert.deepEqual(op.security,[{member:[]}]);
    for(const spec of list){
      assert.equal(spec.additionalProperties,false);
      assert.equal(spec.properties.action.const,spec.title);
      assert.ok(spec.required.every(k=>Object.hasOwn(spec.properties,k)));
      assert.ok(spec['x-promises-response']);
      assert.ok(spec['x-promises-access'].length>10);
      assert.ok(spec['x-promises-retry'].length>10);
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

const success=operation=>operation.responses[200].content['application/json'].schema;
const variants=operation=>operation.requestBody.content['application/json'].schema.oneOf;
const typed=shape=>shape.required?.length||shape.anyOf?.every(typed);

test('staff navigation is optional for older clients and lists only supported mobile workspaces',()=>{
  const home=success(api.paths['/v1/operations'].get);
  assert.ok(!home.required.includes('workspaces'));
  assert.ok(!home.required.includes('ministryInvitation'));
  assert.deepEqual(home.properties.workspaces.items.enum,['ministry','technical','safeguarding','reviewer']);
  assert.equal(home.properties.workspaces.uniqueItems,true);
  assert.equal(home.properties.ministryInvitation.type,'boolean');
});

test('all public operations have a response body shape and retry rule',()=>{
  for(const [path,operations] of Object.entries(api.paths))for(const operation of Object.values(operations)){
    const shape=success(operation);
    assert.ok(typed(shape),path);
    assert.ok(operation['x-promises-retry'].length>10,path);
    assert.match(operation['x-promises-legacy-path'],/^\/api\/[A-Za-z]+$/);
    assert.equal(operation.responses[200].headers['Cache-Control'].schema.const,'private, no-store');
    assert.ok(operation.responses[429].headers['Retry-After']);
  }
});

test('current audio, care and billing request alternatives preserve installed client contracts',()=>{
  const live=Object.fromEntries(variants(api.paths['/v1/live'].post).map(schema=>[schema.title,schema]));
  assert.ok(live.broadcast.required.includes('stream'));
  assert.equal(live.openRelay.properties.mode.const,'phone');
  assert.ok(!live.openRelay.required.includes('mode'),'external encoder clients omit phone mode');
  assert.ok(!live.closeRelay.required.includes('stream'),'older clients can close without a stream identifier');
  assert.equal(live.closeRelay['x-promises-response'].properties.cleared.type,'boolean');
  assert.match(live.closeRelay['x-promises-retry'],/targeted/);
  assert.equal(live.listen.oneOf.length,2);
  const care=Object.fromEntries(variants(api.paths['/v1/operations'].post).map(schema=>[schema.title,schema]));
  assert.equal(care.care.properties.adult.const,true);
  assert.ok(care.care.required.includes('adult'));
  assert.match(care.care['x-promises-retry'],/original requestId/);
  assert.match(care.withdraw['x-promises-access'],/without renewed notice/);
  const billing=variants(api.paths['/v1/billing/checkout'].post);
  assert.deepEqual(billing.map(schema=>schema.title),['stripe','paystack','manage','playIntent','playVerify']);
  assert.equal(billing.find(schema=>schema.title==='playVerify').properties.purchaseToken.writeOnly,true);
});
