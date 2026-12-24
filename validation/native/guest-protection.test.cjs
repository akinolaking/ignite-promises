const test=require('node:test');
const assert=require('node:assert/strict');
const {mountMember}=require('./member-session.cjs');

async function openSettings(app){
  await app.tap('You');await app.tap('Account settings');
}

for(const kind of ['note','prayer'])for(const offline of [false,true]) {
  test('a private '+kind+' survives cancelled sign-out and clears on identity loss '+(offline?'offline':'online'),async t=>{
    const app=await mountMember(t,{confirm:false});
    if(offline)await app.setOnline(false);
    const text='A private member '+kind+'.';
    await openSettings(app);await app.tap('Explore faith');await app.tap('Pray in my own words');
    await app.tap(kind==='note'?'Write a note':'Edit prayer');
    await app.input(text);await app.tap(kind==='note'?'Done':'Save');
    if(kind==='note')await app.tap('Back');
    await app.tap('Finish prayer');await openSettings(app);await app.tap('Sign out');
    assert.equal(app.alerts.at(-1)?.title,'Sign out on this phone?');

    await app.chooseAlert('Stay signed in');await app.tap('Explore faith');
    await app.tap(kind==='note'?'Read my note':'Pray in my own words');
    app.has(text);
    await app.changeIdentity(null);
    app.has('Welcome back');
    assert.doesNotMatch(app.screen(),/guest|Read my note|A private member|Check in/i);
    assert.equal(app.root.findAllByProps({accessibilityRole:'tab'}).length,0);
    assert.equal(app.calls.length,2);
    if(offline)await app.setOnline(true);
    await app.changeIdentity('Sam');
    await openSettings(app);await app.tap('Explore faith');
    assert.doesNotMatch(app.screen(),/Read my note/);
    await app.tap('Pray in my own words');
    assert.ok(!app.screen().includes(text));
    assert.ok(!JSON.stringify([...app.stored]).includes(text));
    assert.deepEqual(app.calls.map(call=>call.url),['/v1/me','/v1/operations','/v1/me','/v1/operations']);
    assert.ok(!JSON.stringify(app.calls).includes(text));assert.deepEqual(app.shares,[]);
  });
}
