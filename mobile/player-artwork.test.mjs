import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {existsSync} from 'node:fs';
import {playerCoverId,gatheringCoverId} from './playerArt.mjs';
import {originals} from './soundtrack.mjs';

test('known private catalogue keys have static locally bundled original covers; unknown items get generic entry art',()=>{
  const ids=new Set(originals.map(playerCoverId));
  assert.equal(ids.size,6);
  for(const id of ids)assert.ok(existsSync(new URL('./assets/promises-artwork/'+id+'.png',import.meta.url)));
  assert.equal(playerCoverId('Still'),'cover-rest');
  assert.equal(playerCoverId('Way Maker'),'cover-hope');
  assert.equal(playerCoverId('Promises'),'cover-comfort');
  assert.equal(playerCoverId('Goodness of God'),'cover-gratitude');
  assert.equal(playerCoverId({key:'still'}),'cover-reflection');
  assert.equal(playerCoverId({key:'hymn-0'}),'cover-reflection');
  assert.equal(playerCoverId({key:'hymn-33'}),'worship-listening');
  assert.equal(playerCoverId({key:'unrecognised',title:'Private recording'}),'worship-listening');
});

test('gathering art recognises only public cover themes and actual waiting or ended state; role and private content are ignored',()=>{
  for(const [title,id] of [['Sunday Worship','room-worship'],['Morning Prayer','room-prayer'],['Bible Study','room-scripture'],['Faith Conversation','room-conversation']]){
    for(const role of ['host','co-host','member'])assert.equal(gatheringCoverId({title,role}),id);
    assert.ok(existsSync(new URL('./assets/promises-artwork/'+id+'.png',import.meta.url)));
  }
  assert.equal(gatheringCoverId({title:'Private Prayer',restricted:true}), 'gathering-sunset');
  assert.equal(gatheringCoverId({title:'Private Prayer',restricted:true,caption:'Bible Study',role:'host'}),'gathering-sunset');
  assert.equal(gatheringCoverId({title:'General',caption:'Prayer',moodId:'grateful',guest:'guest',onAir:true}),'gathering-sunset');
  assert.equal(gatheringCoverId({mode:'scripture',title:'General'}),'room-scripture');
  assert.equal(gatheringCoverId({title:'Sunday Worship',waiting:true}),'room-lobby');
  assert.equal(gatheringCoverId({title:'Sunday Worship',needsPass:true}),'room-lobby');
  assert.equal(gatheringCoverId({title:'Sunday Worship',scheduled:true}),'room-lobby');
  assert.equal(gatheringCoverId({title:'Sunday Worship',startsAt:'2027-01-01T00:00:00Z'},0),'room-lobby');
  assert.equal(gatheringCoverId({title:'Sunday Worship',ended:true,scheduled:true}),'room-ended');
});
