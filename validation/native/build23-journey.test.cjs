const test=require('node:test'),assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const {localDay,shiftDay,dayLabel}=require('../../mobile/historyCalendar.mjs');
const env={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true',EXPO_PUBLIC_PROMISES_JOURNEY_INSIGHTS_V2:'true'};
const now=localDay(),prior=shiftDay(now,-1);
const entries=[{day:now,ref:'Psalm 46:1',moodId:'worried',reflection:'Today private note'},{day:prior,ref:'Psalm 147:3',moodId:'sad',reflection:'Earlier private note'}];
const card={id:'fixture',day:now,title:'Saved devotional fixture',reference:'John 3:16',contributor:'Fixture',contributorId:'author',topic:'Faith',ministry:'Fixture',series:'Fixture',excerpt:'Fixture excerpt',scripture:'Fixture scripture',prayer:'Fixture prayer'};
const fixture=(history,hasToday=true)=>({url})=>{
 if(url==='/v1/me')return Response.json({sync:true,adFree:true,access:'included',profile:{name:'Ada',age:35,gender:'undisclosed'},history});
 if(url.startsWith('/v1/today')&&hasToday)return Response.json({slots:Array.from({length:7},(_,i)=>({day:shiftDay(now,i),card:i?null:card,locked:i>0})),today:now,start:now,contributors:[],saved:[card],followed:[]});
 return Response.json({},{status:503});
};
function subordinate(app){
 const order=app.screen();
 assert.ok(order.indexOf('Journal')<order.indexOf('More for your journey'));
 assert.ok(order.indexOf('More for your journey')<order.indexOf('Prayer journey'));
 assert.ok(order.indexOf('Prayer journey')<order.indexOf('Journey highlights'));
}
for(const [width,fontScale] of [[320,1.5],[390,1]])test('mounted Journal stays primary and related navigation is secondary '+width+'/'+fontScale,async t=>{
 const app=await mount(t,{signedIn:true,todayEnabled:true,environment:env,width,fontScale,respond:fixture(entries)});
 await app.tap('journey');subordinate(app);app.has('Recent reflections');app.has('Today private note');app.has('Earlier private note');
 const control=app.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Prayer journey');
 assert.equal(control.props.accessibilityRole,'button');
 const cardStyle=control.props.style({pressed:false}).filter(Boolean);
 assert.ok(cardStyle.some(x=>x.minHeight>=44));
 const container=control.parent; // actual RN View wrapping the two pressables
 assert.ok(container.props.style.flat().some(s=>s?.flexDirection===(width/fontScale<335?'column':'row')));
 await app.tap('Open full journal');app.has('Today private note');assert.doesNotMatch(app.screen(),/More for your journey/);
 await app.tap('Back to Journey');subordinate(app);
 await app.tap('From Today');app.has('Saved devotional fixture');assert.doesNotMatch(app.screen(),/Today private note|More for your journey/);
 await app.tap('Personal');subordinate(app);
 await app.tap('Prayer journey');app.has('Prayer journey');await app.back();subordinate(app);
 await app.tap('Journey highlights');app.has('Show private Journey insights');await app.back();subordinate(app);
 await app.tap('Open reflection, '+dayLabel(prior));app.has('Scripture · 1 of 3');
});
test('new member has direct private journal access before related cards; no fake recent material or empty devotional count on unavailable feed',async t=>{
 const app=await mount(t,{signedIn:true,environment:env,width:320,fontScale:1.5,respond:fixture([],false)});
 await app.tap('journey');subordinate(app);app.has('How are you feeling?');app.has('My journal');assert.doesNotMatch(app.screen(),/0 from Today/);
 await app.tap('My journal');app.has('No reflections saved yet.');assert.doesNotMatch(app.screen(),/More for your journey/);
});
