const {mountMember}=require('./member-session.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const {localDay,shiftDay}=require('../../mobile/historyCalendar.mjs');
const {savedMoment}=require('../../mobile/moment.mjs');
const {readings}=require('../../modules/recommendations/index.mjs');
const {chapterText}=require('../../modules/recommendations/index.mjs');

const today=localDay();
const custom='Lord, help me carry this peace into the afternoon.';
const peaceful={day:today,moodId:'peaceful',ref:'Isaiah 26:3',reflection:'My private journal.',
  context:{prayer:custom,source:'Your own words',translation:'KJV',moodIds:['peaceful','tired']}};

function member(history=[peaceful]){
  return async ({url,method})=>{
    assert.equal(method,'GET','Opening or leaving a screen must never write data');
    if(['/v1/me','/v1/me?access=1'].includes(url))return Response.json({
      sync:true,access:'subscription',adFree:true,profile:{name:'Ada',age:24,gender:'undisclosed'},history,journalLimit:2000});
    if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
    if(url==='/v1/media?id=peaceful&chapter=WEB')return Response.json(chapterText({chapter:'ISA.26',ref:'Isaiah 26:3'}));
    if(url.startsWith('/v1/media?id='))return Response.json({});
    assert.fail('Unexpected call '+url);
  };
}

test('every legacy catalogue reference consistently restores its own prayer and song without guessing another reference',()=>{
  for(const reading of readings){
    const entry={day:today,ref:reading.ref,moodId:reading.id};
    const restored=savedMoment(entry);
    assert.equal(restored.ref,reading.ref);
    assert.equal(restored.prayer,reading.prayer);
    assert.equal(restored.song,reading.song);
    assert.equal(restored.reopened,true);
    assert.deepEqual(savedMoment(entry),restored);
  }
  assert.equal(savedMoment({day:today,ref:'Not a catalogue reading',moodId:'peaceful'}),null);
});

test('an offline daily reading is stable across Today, Bible and Pray, without inventing a feeling or a saved day',async t=>{
  const app=await mountMember(t,{platform:'android'});
  await app.setOnline(false);
  await app.tap('Read & pray');app.has('Psalm 56:3');
  assert.doesNotMatch(app.screen(),/Uncertain|Save to Journey|Your first check-in/);
  await app.tap('Pray with this verse');app.has('Lord, walk with me');
  await app.tap('Finish prayer');await app.back();await app.tap('Pray');app.has('Psalm 56:3');
  await app.tap('Edit prayer');await app.input(custom);await app.tap('Save');
  await app.tap('Psalm 56:3');await app.tap('Pray with this verse');app.has(custom);
  await app.back();await app.back();app.has(custom);
  await app.tap('Finish prayer');app.has('Choose a feeling to start your Journey.');
  assert.equal(app.calls.length,2);
});

test('member check-in survives the player, scripture, nested prayer, Android Back and an explicit Journey save',async t=>{
  const app=await mountMember(t,{platform:'android',confirm:false,save:true});
  await app.tap('Check in');await app.tap('Choose feelings');await app.tap('Peaceful');
  await app.tap('Review my feelings');await app.tap('Open my Promise');
  await app.tap('Edit prayer');await app.input(custom);await app.tap('Use my words');
  await app.tap('Open A gentle place by Promises');app.has('A gentle place');app.has('Read Isaiah 26');
  app.has('Promises · Instrumental');assert.doesNotMatch(app.screen(),/Spotify|Lord, help me/i);
  assert.deepEqual(app.deckEvents,[]);
  await app.tap('Read Isaiah 26');app.has('Isaiah 26:3');await app.tap('Today');
  assert.equal(app.alerts.at(-1).title,'Leave this check-in?');await app.chooseAlert('Keep reading');
  await app.tap('Pray with this verse');app.has(custom);
  await app.back();await app.back();app.has('A gentle place');app.has('Read Isaiah 26');
  await app.tap('Pray');app.has(custom);await app.tap('Finish prayer');
  await app.tap('Minimise');app.has('Your Promise');app.has(custom);
  await app.tap('Save to Journey');app.has('Your first check-in');
  await app.tap('Today');app.has('Isaiah 26:3');await app.tap('Pray');app.has(custom);
  await app.back();await app.tap('Read & pray');app.has(custom);
  await app.back();await app.tap('Check in');await app.tap('Choose feelings');await app.tap('Peaceful');
  await app.tap('Review my feelings');await app.tap('Open my Promise');app.has(custom);
  const edits=app.calls.filter(c=>c.method!=='GET');
  assert.equal(edits.length,1);assert.equal(edits[0].body.context.prayer,custom);
  assert.deepEqual(app.links,[]);assert.deepEqual(app.shares,[]);
  assert.ok(!JSON.stringify([...app.stored]).includes(custom));
});

test('member Today, Bible, chapter, share, music and reflection use the saved moment without writes or accidental disclosure',async t=>{
  const app=await mount(t,{platform:'android',signedIn:true,respond:member()});
  app.has('Isaiah 26:3');assert.doesNotMatch(app.screen(),/My private journal|Lord, help me/);
  await app.tap('Bible');app.has('Isaiah 26');await app.tap('Read chapter · WEB');
  app.has('Close chapter');await app.tap('Close chapter');
  await app.tap('Pray with this verse');app.has(custom);await app.tap('Finish prayer');
  await app.tap('Share Isaiah 26:3');assert.equal(app.shares.length,1);
  assert.match(app.shares[0].message,/Isaiah 26:3/);
  assert.doesNotMatch(app.shares[0].message,/Lord, help me|My private journal|Peaceful|Tired/);
  await app.tap('Open player · A gentle place');app.has('Read Isaiah 26');app.has('A gentle place');
  assert.doesNotMatch(app.screen(),/My private journal|Lord, help me|Spotify/i);
  assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
  await app.tap('Minimise');app.has('Continue in Bible.com');await app.back();app.has('How are you feeling?');
  await app.tap('Pray');app.has(custom);await app.tap('Read reflection');assert.equal(app.field(),peaceful.reflection);
  await app.back();app.has(custom);app.has('Peaceful · Tired');
  await app.back();app.has(custom);await app.back();app.has('Today so far');
  assert.deepEqual(app.calls.filter(r=>r.method!=='GET'),[]);
  assert.ok(!JSON.stringify(app.calls).includes(custom));
});

test('Android back unwinds History, calendar, Journey and settings in their own order',async t=>{
  const app=await mount(t,{platform:'android',signedIn:true,respond:member()});
  await app.tap('Journey');await app.tap('History');await app.tap('Journal');app.has('My private journal.');
  await app.back();app.has('Check in');assert.doesNotMatch(app.screen(),/My private journal/);
  await app.back();app.has('Your first check-in');await app.back();app.has('Today so far');
  await app.tap('You');await app.tap('Account settings');await app.tap('Storage and offline use');
  await app.tap('Offline files');await app.back();app.has('Storage and offline use');
  await app.back();app.has('Account settings');await app.back();app.has('Profile');
});

test('an older entry keeps its own passage and private prayer, then returns to the same journal',async t=>{
  const prior={...peaceful,day:shiftDay(today,-2)};
  const app=await mount(t,{platform:'android',signedIn:true,respond:member([prior])});
  await app.tap('Journey');await app.tap('Journal');await app.tap('Read entry');
  app.has('A prayer for this moment');app.has(custom);
  await app.tap('Open music queue');app.has('For this moment');app.has('A gentle place');
  assert.doesNotMatch(app.screen(),/My private journal|Lord, help me/i);
  app.has('Discover on Spotify');
  assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
  await app.back();
  app.has(custom);await app.back();app.has('My journal');
  await app.tap('Today');await app.tap('Pray');assert.ok(!app.screen().includes(custom));
});

test('a saved check-in keeps its own offline queue, title and prayer without autoplay or third-party links',async t=>{
  const app=await mount(t,{platform:'android',signedIn:true,respond:member()});
  await app.setOnline(false);
  const requests=app.calls.length;
  await app.tap('Music');app.has('For this moment');
  const tracks=()=>app.root.findAllByType('Pressable')
    .map(p=>p.props.accessibilityLabel).filter(name=>name?.startsWith('Select queued song '));
  const original=tracks();
  assert.equal(original[0],'Select queued song A gentle place');
  assert.equal(new Set(original).size,original.length);
  assert.ok(original.length>1);
  await app.tap(original[1]);app.has('Read Isaiah 26');
  app.has(original[1].slice('Select queued song '.length));
  await app.tap('Music queue');assert.deepEqual(tracks(),original);
  assert.doesNotMatch(app.screen(),/My private journal|Lord, help me|Spotify/i);
  await app.back();await app.tap('Minimise');app.has('Felt peaceful');
  await app.tap('Pray');app.has(custom);
  assert.deepEqual(app.deckEvents,[]);assert.deepEqual(app.links,[]);
  assert.equal(app.calls.length,requests);
});

test('a bookmarked daily passage remains distinct from the check-in on Today and Journey',async t=>{
  const app=await mountMember(t,{platform:'android',save:true});
  await app.tap('Save verse');await app.tap('Grateful');
  app.has('Psalm 107:1');await app.tap('Saved verse, Psalm 56:3');app.has('Psalm 56:3');
  await app.back();await app.tap('Read & pray');app.has('Psalm 107:1');
  await app.back();await app.tap('Pray');app.has('Psalm 107:1');
  await app.tap('Psalm 107:1');await app.tap('Open player · A grateful heart');app.has('Read Psalm 107');
  app.has('A grateful heart');assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
  await app.tap('Minimise');
  app.has('Continue in Bible.com');await app.back();app.has('Finish prayer');await app.back();app.has('Today so far');
  await app.tap('Journey');await app.tap('Saved verse, Psalm 56:3');app.has('Psalm 56:3');
  await app.back();app.has('Your first check-in');await app.tap('Grateful');app.has('Psalm 107:1');
  assert.deepEqual(app.calls.filter(c=>c.method!=='GET').map(c=>c.body.moodId),['grateful']);
});
