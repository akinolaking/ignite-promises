const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');

for(const kind of ['note','prayer'])for(const offline of [false,true]) {
  const direction=offline?'leaving':'entering';
  test('a private '+kind+' requires confirmation before '+direction+' offline guest mode',async t=>{
    const app=await mount(t,{configured:true,confirm:false,respond:()=>assert.fail('Guest edits must stay local')});
    await app.tap(offline?'Continue offline as guest':'Continue as guest');
    const change=offline?'Return online':'Use offline guest mode';
    const text='A private guest '+kind+'.';
    await app.tap('you');await app.tap('Explore faith');await app.tap('Pray in my own words');
    await app.tap(kind==='note'?'Write a note':'Edit prayer');
    await app.input(text);await app.tap(kind==='note'?'Done':'Save');
    if(kind==='note')await app.tap('Back');
    await app.tap('Finish prayer');await app.tap('you');await app.tap(change);
    assert.equal(app.alerts.at(-1)?.title,'Leave this guest session?');

    await app.chooseAlert('Stay here');await app.tap('today');await app.tap('you');await app.tap('Explore faith');
    await app.tap(kind==='note'?'Read my note':'Pray in my own words');
    app.has(text);
    await app.tap('Back');await app.tap('Back to Today');
    await app.tap('you');await app.tap(change);
    assert.equal(app.alerts.length,2);
    await app.chooseAlert('Leave');
    assert.equal(app.screen().includes('Offline guest mode'),!offline);
    if(offline)await app.tap('Continue as guest');
    await app.tap('you');await app.tap('Explore faith');
    assert.doesNotMatch(app.screen(),/Read my note/);
    await app.tap('Pray in my own words');
    assert.ok(!app.screen().includes(text));
    assert.ok(!JSON.stringify([...app.stored]).includes(text));
    assert.deepEqual(app.calls,[]);assert.deepEqual(app.shares,[]);
  });
}
