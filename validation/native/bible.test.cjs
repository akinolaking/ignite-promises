const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const {books,bible,step,valid,search}=require('../../mobile/webu/index.mjs');
test('all WEB Updated chapters can be visited in both directions and references resolve',()=>{
  assert.equal(books.length,66);
  assert.equal(Object.values(bible).flat().length,1189);
  assert.equal(Object.values(bible).flat(2).length,31098);
  let last=null;
  for(const [b,name] of books.entries())for(const [c,rows] of bible[name].entries()){
    assert.deepEqual(step([b,c],-1),last);
    if(last)assert.deepEqual(step(last,1),[b,c]);
    last=[b,c];assert.ok(rows.length);
    const seen=new Set();
    for(const [v,text] of rows){
      assert.ok(valid([b,c,v])&&text.trim().length);
      assert.equal(seen.has(v),false);seen.add(v);
    }
  }
  assert.equal(step(last,1),null);
  assert.deepEqual(search('John 3:16'),[[42,2,16]]);
  assert.deepEqual(search('Psalm 56:3'),[[18,55,3]]);
  assert.equal(search('God').length,60);
  assert.equal(search('John 500:1').length,0);
});
const respond=()=>Response.json({proEnabled:false,access:'included',adFree:true,history:[],profile:{name:'Ella'},sync:true});
test('included member reaches saved Scripture from Today and You, reads offline and sees no billing prompt',async t=>{
  const app=await mount(t,{signedIn:true,respond,platform:'android'});
  const {tap,has,screen,input,calls,back}=app;
  const before=calls.length;
  await tap('Saved verses');has('Tap the star');
  await tap('Search');await input('John 3:16');await tap('Find verses');await tap('John 3:16');
  has('For God so loved');await tap('Save John 3:16');await tap('Next chapter');has('John 4');
  await tap('History');has('John 3:16');await tap('Clear reading history');has('Chapters you read');
  await tap('Saved');has('John 3:16');await back();
  assert.equal(calls.length,before);
  await tap('You');await tap('Saved verses');has('John 3:16');await tap('John 3:16');
  await tap('Remove John 3:16');await tap('Saved');has('Tap the star');await back();
  await tap('Account settings');assert.doesNotMatch(screen(),/Plan and billing|Promises Pro|everything free/i);
  await tap('Done');await tap('today');await tap('Check in');await tap('Use voice');has('Tap to speak');
});
test('Bible tab browses by book and chapter even with Pro limits enabled',async t=>{
  const app=await mount(t,{signedIn:true,respond:()=>Response.json({proEnabled:true,access:'free',adFree:false,history:[],profile:{},sync:true})});
  await app.tap('Bible');await app.tap('Browse the Bible');await app.tap('Genesis');await app.tap('1');
  app.has('In the beginning, God created');await app.tap('Next chapter');app.has('Genesis 2');
  await app.tap('Previous chapter');app.has('Genesis 1');assert.equal(app.calls.length,1);
});

test('gated offline BSB reader selects an actual edition, saves and marks verses, shares attributed text and reopens privately',async t=>{
  const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'};
  const app=await mount(t,{signedIn:true,respond,environment,platform:'android'});
  await app.tap('Saved verses');app.has('Berean Standard Bible');app.has('Select a verse');
  await app.tap('Search');await app.input('John 3:16');await app.tap('Find verses');await app.tap('John 3:16 · BSB');
  app.has('For God so loved the world');await app.tap('John 3:16');await app.tap('Save');await app.tap('Highlight');await app.tap('Warm amber');
  await app.tap('Emoji');await app.tap('🙏 Prayer');await app.tap('Note');await app.input('Private test reflection');await app.tap('Save note');
  await app.tap('Share');app.has('Public domain');await app.tap('Copy passage');assert.match(app.clipboard[0],/Public domain/);assert.doesNotMatch(app.clipboard[0],/Private test reflection/);await app.tap('Share');await app.tap('Share passage');assert.equal(app.shares.length,1);assert.doesNotMatch(app.shares[0].message,/Private test reflection/);
  await app.tap('Clear');await app.tap('Library');await app.tap('Notes');app.has('Private test reflection');app.has('Warm amber');
  await app.tap('BSB · Offline');await app.tap('Literal Standard Version');await app.tap('Back');app.has('Literal Standard Version');
  await app.tap('Search');await app.input('John 3:16');await app.tap('Find verses');await app.tap('John 3:16 · LSV');app.has('Literal Standard Version');
  await app.tap('Library');app.has('Private test reflection');await app.back();
  await app.tap('Saved verses');app.has('Literal Standard Version');await app.tap('Notes');app.has('Private test reflection');
  await app.back();await app.changeIdentity('different');await app.tap('Saved verses');assert.doesNotMatch(app.screen(),/Private test reflection/);
});

test('gated default edition settings apply to new recommendation and full chapter without relabelling the authored devotional',async t=>{
  const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'};
  const app=await mount(t,{signedIn:true,respond,environment,platform:'android'});
  app.has('Psalm 56:3 · BSB');
  await app.tap('Saved verses');await app.tap('BSB · Offline');await app.tap('Free Bible Version');await app.back();await app.back();
  app.has('Psalm 56:3 · FBV');await app.tap('Read & pray');app.has('Free Bible Version   ·   FBV');
  await app.tap('Read chapter · FBV');assert.doesNotMatch(app.screen(),/© 2018 Dr. Jonathan Gallagher|CC BY-SA/);await app.back();
  await app.tap('Check in');await app.tap('Type it out');await app.input('I am very worried');await app.tap('Find my feeling');await app.tap('Worried');await app.tap('See my Promise');
  app.has('Psalm 46:1 · FBV');await app.tap('Read chapter · FBV');app.has('Psalm 46');
});

test('NKJV remains unavailable until the gated approved online capability is returned; no protected body is persisted or shared',async t=>{
  const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'};
  let approved=false;
  const onlineRespond=request=>{
    if(request.url==='/v1/media?edition=NKJV&access=1')return Response.json({edition:'NKJV',available:approved,onlineOnly:true});
    if(request.url.startsWith('/v1/media?edition=NKJV&passage=')){
      assert.ok(approved);
      const id=new URL('https://promises.invalid'+request.url).searchParams.get('passage');
      return Response.json({id,reference:id==='JHN.3'?'John 3':'John 3:16',version:'NKJV',verse:'Synthetic approved display-only NKJV fixture',attribution:'Synthetic publisher notice · YouVersion',offline:false,shareAllowed:false,presentationAllowed:false});
    }
    return respond(request);
  };
  const app=await mount(t,{signedIn:true,respond:onlineRespond,environment,platform:'android'});
  await app.tap('Saved verses');await app.tap('BSB · Offline');app.has('Not currently available to this app');assert.doesNotMatch(app.screen(),/Open NKJV online/);
  await app.back();await app.back();approved=true;await app.tap('Bible');app.has('New King James Version');
  await app.tap('Browse the Bible');app.has('New King James Version');await app.tap('John');await app.tap('3');app.has('Synthetic approved display-only NKJV fixture');app.has('Synthetic publisher notice');
  assert.doesNotMatch(app.screen(),/Share passage|Copy passage|Private note|Highlight/);
  assert.doesNotMatch(JSON.stringify([...app.stored]),/Synthetic approved display-only NKJV fixture/);
  await app.tap('Search');await app.input('John 3:16');await app.tap('Open reference');app.has('John 3:16');
  await app.setOnline(false);app.has('offline Bible');assert.doesNotMatch(app.screen(),/Synthetic approved display-only NKJV fixture/);
  app.has('Berean Standard Bible');await app.setOnline(true);app.has('Synthetic approved display-only NKJV fixture');
  assert.equal(app.shares.length,0);
});

test('account settings has My default Bible and Legal, and explicit offline preference survives the reader reopening',async t=>{
 const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'};
 const app=await mount(t,{signedIn:true,respond,environment,platform:'android'});
 await app.tap('You');await app.tap('Account settings');await app.tap('My default Bible');
 app.has('Available offline');app.has('Berean Standard Bible (BSB)');app.has('Literal Standard Version (LSV)');app.has('Free Bible Version (FBV)');app.has('World English Bible Updated (WEB)');
 assert.doesNotMatch(app.screen(),/CC BY-SA 4.0|https:\/\/creativecommons/);
 await app.tap('Literal Standard Version');await app.tap('Use offline Bible only');await app.tap('Back');
 await app.tap('Legal · Bible translations');app.has('CC BY-SA 4.0');app.has('Berean Standard Bible');app.has('Thomas Nelson');await app.tap('Back');
 await app.tap('My default Bible');app.has('Use LSV only');await app.tap('Back');await app.tap('Done');await app.tap('Bible');
 app.has('Literal Standard Version');await app.tap('Open Bible reader');app.has('Psalms 46');app.has('Literal Standard Version');
 await app.tap('Back');app.has('Scripture');
});

test('all four installed Bibles can be switched and read after connection loss without provider or download requests',async t=>{
 const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'};
 const app=await mount(t,{signedIn:true,respond,environment,platform:'android'});
 await app.setOnline(false);
 const seen=app.calls.length;
 await app.tap('Saved verses');
 const {editions,passage}=require('../../modules/scripture/index.mjs');
 for(const id of ['BSB','WEB','LSV','FBV']){
  const version=editions[id];
  const current=app.root.findAllByType('Pressable').find(node=>/ · Offline$/.test(node.props.accessibilityLabel||''));
  assert.ok(current);
  await app.tap(current.props.accessibilityLabel);await app.tap(version.name);await app.tap('Done');
  await app.tap('Search');await app.input('John 3:16');await app.tap('Find verses');await app.tap('John 3:16 · '+id);
  app.has(passage(id,{book:'JHN',chapter:3,start:16}).text);
  app.has(version.name);
  await app.tap('Library');
 }
 assert.equal(app.calls.length,seen);
});

test('elevated Bible browse is local, filters Testament/books and keeps responsive chapters and recent references at narrow large text',async t=>{
 const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'};
 const app=await mount(t,{signedIn:true,respond,environment,platform:'android',width:320,height:550,fontScale:1.6});
 await app.setOnline(false);
 const requests=app.calls.length;
 await app.tap('Bible');await app.tap('Browse the Bible');app.has('Browse by book');app.has('39 books');app.has('27 books');
 const nodes=()=>app.root.findAllByType('Pressable');
 const byLabel=label=>nodes().find(n=>n.props.accessibilityLabel===label);
 assert.equal(books.filter(name=>byLabel(name)).length,66);
 assert.ok(byLabel('1 Thessalonians').props.style.some(x=>x?.width===284),'one full-width book card at narrow/large text');
 await app.tap('Filter New Testament');assert.equal(books.filter(name=>byLabel(name)).length,27);assert.ok(!byLabel('Genesis'));
 await app.input('1 Cor');assert.equal(books.filter(name=>byLabel(name)).length,1);assert.ok(byLabel('1 Corinthians'));
 await app.tap('1 Corinthians');app.has('Choose a chapter');app.has('16 chapters');
 const numeric=nodes().filter(n=>/^\d+$/.test(n.props.accessibilityLabel||''));
 assert.equal(numeric.length,16);
 assert.ok(numeric.every(n=>n.props.style.some(x=>x?.width>=44&&x.width<=284)));
 await app.tap('14');app.has('1 Corinthians 14');await app.tap('Next chapter');app.has('1 Corinthians 15');
 await app.tap('Back');app.has('Choose a chapter');assert.equal(byLabel('15').props.accessibilityState.selected,true);
 await app.tap('Back');assert.equal(app.root.findByProps({accessibilityLabel:'Find a Bible book'}).props.value,'1 Cor');
 await app.input('not a Bible book');app.has('No books found.');await app.tap('Show all books');
 assert.equal(books.filter(name=>byLabel(name)).length,66);
 app.has('Continue reading');await app.tap('Continue at 1 Corinthians 15:1 · BSB');app.has('1 Corinthians 15');app.has('Berean Standard Bible');
 await app.tap('Books');await app.tap('Filter Old Testament');assert.equal(books.filter(name=>byLabel(name)).length,39);
 await app.input('psa');await app.tap('Psalms');app.has('150 chapters');
 assert.equal(nodes().filter(n=>/^\d+$/.test(n.props.accessibilityLabel||'')).length,150);
 await app.tap('150');app.has('Psalms 150');await app.tap('Next chapter');app.has('Proverbs 1');
 assert.equal(app.calls.length,requests,'book filters, chapter selection and reading all remain local');
});
