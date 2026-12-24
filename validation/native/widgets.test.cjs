const test = require('node:test');
const assert = require('node:assert/strict');
const {mount, loadScreen} = require('./harness.cjs');

function widgets(update) {
  return loadScreen('HomeWidgets', {
    expo: {requireOptionalNativeModule: name => {
      assert.equal(name, 'PromisesWidgets');
      return update ? {update} : null;
    }},
  });
}

test('the launcher receives a minimal snapshot and a clear signal', () => {
  const calls = [];
  const bridge = widgets((key, raw) => calls.push([key, JSON.parse(raw)]));
  bridge.updateReminderWidget({enabled:true,time:'08:00',prayerTime:'21:30',userId:'private'});
  bridge.updateReminderWidget({enabled:false,time:'08:00',prayerTime:'24:00'});
  bridge.updateMusicWidget({title:'  Amazing  Grace ',playing:true,personalData:'private'});
  bridge.updateMusicWidget({title:'file:///my/recording.wav',playing:false});
  bridge.updateMusicWidget({title:'private recording.mp3',playing:true});
  bridge.updateMusicWidget(null);
  bridge.clearHomeWidgets();
  assert.deepEqual(calls, [
    ['reminders',{daily:'08:00',prayer:'21:30'}],
    ['reminders',{daily:'',prayer:''}],
    ['music',{title:'Amazing Grace',playing:true}],
    ['music',{title:'Worship music',playing:false}],
    ['music',{title:'Worship music',playing:true}],
    ['music',{}],
    ['clear',{}],
  ]);
});

test('widget links restrict actions and unsupported launchers leave sign-out usable', () => {
  const bridge = widgets();
  for (const route of ['prayer','check','reminders','player']) {
    assert.equal(bridge.widgetDestination('ignitepromises://widget/' + route), route);
  }
  for (const bad of [null, 'ignitepromises://widget/player?user=1','https://widget/player',
    'ignitepromises://widget/delete','ignitepromises://widget/../player']) {
    assert.equal(bridge.widgetDestination(bad), null);
  }
  bridge.clearHomeWidgets();
  widgets(() => { throw Error('launcher unavailable'); }).clearHomeWidgets();
});

const respond = ({url}) => url.startsWith('/v1/me') ?
  Response.json({profile:{name:'Sarah'},history:[],sync:true,access:'free',adFree:false}) :
  Response.json({}, {status:503});

for (const route of ['check','reminders','prayer','player']) {
  test('signed-in cold start from the ' + route + ' widget', async t => {
    const app = await mount(t, {signedIn:true, initialURL:'ignitepromises://widget/' + route, platform:'android', respond});
    app.has(({check:'Type it out',prayer:'Finish prayer',player:'Play this queue',reminders:'Daily reminder'})[route]);
    if (route==='player') {
      assert.deepEqual(app.deckEvents, []);
      await app.tap('Play this queue');
      app.has('Now playing');
      assert.deepEqual(app.deckEvents, ['play']);
      assert.doesNotMatch(app.screen(),/Spotify/);
    }
    assert.deepEqual(app.links,[]);
  });
}

test('iOS widget taps switch destinations while signed in and ignore unknown routes', async t => {
  const app = await mount(t, {signedIn:true, platform:'ios', respond});
  await app.link('ignitepromises://widget/reminders');
  app.has('Daily reminder');
  await app.link('ignitepromises://widget/prayer');
  app.has('Finish prayer');
  const before = app.screen();
  await app.link('ignitepromises://widget/delete');
  assert.equal(app.screen(), before);
});

test('a signed-out widget tap cannot bypass sign-in', async t => {
  const app = await mount(t, {configured:true,signedIn:false, initialURL:'ignitepromises://widget/check',
    platform:'android',respond});
  await app.link('ignitepromises://widget/prayer');
  app.has('Welcome back');
  assert.doesNotMatch(app.screen(), /Type it out|Finish prayer/);
  assert.deepEqual(app.calls,[]);
});

test('opening the music widget re-enters the same playing track without starting another player', async t=>{
  const app=await mount(t,{signedIn:true,platform:'ios',respond});
  await app.link('ignitepromises://widget/player');
  await app.tap('Play this queue');
  await app.tap('Next track');
  app.has('Now playing');
  const {forMoment}=require('../../mobile/soundtrack.mjs');
  const title=forMoment(null)[1].title;
  app.has(title);
  await app.tap('Minimise');
  await app.link('ignitepromises://widget/player');
  app.has(title);app.has('Now playing');
  assert.deepEqual(app.deckEvents,['play','pause','release','play']);
  assert.deepEqual(app.links,[]);
});

test('music widget follows pause, resume, completion and explicit stop without sharing file information', async ()=>{
  const {originals}=require('../../mobile/soundtrack.mjs');
  const writes=[];
  let status;
  const player=loadScreen('Soundtrack',{
    react:require('react'),
    './HomeWidgets':widgets((key,raw)=>writes.push([key,JSON.parse(raw)])),
    'expo-audio':{
      setAudioModeAsync:async()=>{},
      createAudioPlayer(source){
        assert.equal(typeof source,'number');
        return {
          currentStatus:{isLoaded:true,duration:104},
          addListener(event,callback){
            assert.equal(event,'playbackStatusUpdate');status=callback;
            return {remove(){ status=null; }};
          },
          play(){},pause(){},remove(){}
        };
      }
    }
  });
  const [first,second]=originals;
  const last=()=>writes.at(-1);
  await player.startSoundtrack([first,second]);
  assert.deepEqual(last(),['music',{title:first.title,playing:true}]);
  status({playing:false});
  assert.deepEqual(last(),['music',{title:first.title,playing:false}]);
  status({playing:true});
  assert.deepEqual(last(),['music',{title:first.title,playing:true}]);
  status({didJustFinish:true});
  assert.deepEqual(last(),['music',{title:second.title,playing:true}]);
  status({didJustFinish:true});
  assert.deepEqual(last(),['music',{}]);
  await player.startSoundtrack([second]);
  assert.deepEqual(last(),['music',{title:second.title,playing:true}]);
  player.stopSoundtrack();
  assert.deepEqual(last(),['music',{}]);
  assert.equal(status,null);
});
