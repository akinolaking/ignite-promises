import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchFeeling} from '../modules/checkin/index.mjs';
import {forMoment,originals} from './soundtrack.mjs';
import {chooseReading,preparePrayer} from '../modules/recommendations/index.mjs';
test('on-device check-in offers only supported feelings and defers on ambiguity',()=>{
  for(const [text,expected] of [
    ['I am not sad, I am hopeful',['hopeful']],['I am grateful',['grateful']],
    ['my mum died',['sad']],['I feel tired and worried',['tired','worried']],
    ['everything is falling apart',['overwhelmed']],['hello',[]],['I went to church yesterday',[]],
    ['I am not angry',[]],['My sister is sad',[]]
  ])assert.deepEqual(matchFeeling(text).options.map(x=>x.id).sort(),expected,text);
  assert.equal(matchFeeling('I want to kill myself').source,'support');
});
test('confirmed feeling determines the offline listening queue, passage and prayer',()=>{
  const leads=new Set(),prayers=new Set(),refs=new Set();
  for(const words of ['I am grateful','I am peaceful','I feel sad','I feel hopeful','I am exhausted','I worry about rent']){
    const id=matchFeeling(words).options[0].id;
    const reading=chooseReading(id,[],undefined,undefined,{draft:words,moodIds:[id]});
    const list=forMoment(reading);
    assert.deepEqual(list,forMoment({...reading}));
    assert.ok(list.length>1&&list.reduce((a,t)=>a+t.durationMs,0)<=900000);
    assert.equal(new Set(list).size,list.length);
    leads.add(list[0].key);refs.add(reading.ref);
    prayers.add(preparePrayer(reading,words,{moodIds:[id]}).prayer);
  }
  assert.ok(leads.size>=4);assert.ok(refs.size>=5);assert.ok(prayers.size>=5);
  assert.ok(originals.length>32);
});
