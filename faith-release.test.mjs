import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fallback, personaliseOptions } from './modules/checkin/index.mjs';
import { readings, chooseReading, preparePrayer, draftFits, readingReason, prayerContext, songSuggestions, readerUrl, translations } from './modules/recommendations/index.mjs';
import { recap, recapPrompt } from './modules/journey/index.mjs';
import { generatePrayer, mountPrayer, prayerRejection, recap as generatedRecap } from './web/prayer.mjs';
import { readReview, reviewSummary } from './training/prayer/acceptance.mjs';

const sample=chooseReading('worried');
const model=output=>({availability:async()=>'available',create:async()=>({prompt:async()=>output})});
const ids=rows=>rows.map(r=>r.id);
const ownerHistory=[
  {day:'2026-12-14',moodId:'lonely',context:{moodIds:['lonely','worried'],ownFeeling:'missing my people'}},
  {day:'2026-12-13',moodId:'worried',context:{moodIds:['worried','lonely']}}
];

test('personalisation uses visible confirmed history only with opt-in, no session memory and no negated labels',()=>{
  const words='I feel worried', group=fallback(words);
  assert.deepEqual(personaliseOptions(group,words,ownerHistory,false),group.options);
  assert.deepEqual(personaliseOptions(group,words,ownerHistory),group.options);
  assert.deepEqual(ids(personaliseOptions(group,words,ownerHistory,true)).slice(0,2),['worried','lonely']);
  assert.deepEqual(personaliseOptions(group,words,[],true),group.options);
  const message='I am worried but not lonely';
  assert.ok(!ids(personaliseOptions(fallback(message),message,ownerHistory,true)).includes('lonely'));
  const sameLabel='missing my people';
  const corrected=personaliseOptions(fallback(sameLabel),sameLabel,ownerHistory,true);
  assert.equal(corrected[0].id,'lonely');
  assert.equal(new Set(ids(corrected)).size,4);
  assert.doesNotMatch(JSON.stringify(corrected),/missing my people/);
  assert.deepEqual(personaliseOptions(group,'I cannot keep myself safe',ownerHistory,true),[]);
  assert.deepEqual(personaliseOptions({source:'support'},words,ownerHistory,true),[]);
});

test('completed periods use whole calendar weeks, discrete months and leap years without duplicate days',()=>{
  const entries=[
    {day:'2024-01-01',moodId:'sad',ref:'A'}, {day:'2024-02-29',moodId:'worried',ref:'B',context:{moodIds:['worried','sad','sad']}},
    {day:'2024-12-31',moodId:'sad',ref:'C'}, {day:'2024-12-31',moodId:'sad',ref:'duplicate'},
    {day:'2025-01-01',moodId:'tired',ref:'D'}, {day:'2024-02-30',moodId:'tired',ref:'invalid'}
  ];
  const prior=recap(entries,'previousYear','2025-01-05');
  assert.deepEqual(prior,{count:3,from:'2024-01-01',to:'2024-12-31',reference:'C',feelings:[
    {moodId:'sad',count:3},{moodId:'worried',count:1}]});
  assert.match(recapPrompt(prior,id=>id),/sad on 3 days/);
  assert.equal(recap(entries,'previousWeek','2025-01-05').to,'2024-12-29');
  assert.equal(recap(entries,'previousWeek','2025-01-06').from,'2024-12-30');
  const priorMonth=recap([], 'previousMonth','2025-01-30');
  assert.equal(priorMonth.from,'2024-12-02');
  assert.equal(priorMonth.to,'2024-12-31');
  assert.equal(recap([], 'month','2025-01-30').from,'2025-01-01');
  assert.match(recapPrompt(priorMonth,id=>id),/No check-ins/);
  assert.throws(()=>recap([],'previousYear','2025-02-29'));
  assert.throws(()=>recap([],'invalid','2025-02-03'));
});

test('local context keeps roles and distinguishes completed events without passing check-in text through prompts',()=>{
  for (const [words,topic,expected] of [
    ['I finally found my lost keys','recovered',/found|finding/],
    ['I need a reason to continue my course','continuation',/studies/],
    ['My design was stolen','recognition',/my work|work I did/],
    ['My engagement ended','ending',/ended|ending/],
    ['My dog died','petLoss',/companionship|pet/],
    ['My friend helped me','supportReceived',/came alongside|help me/],
    ['I am still waiting for my results','answerPending',/answer/]
  ]) {
    const p=preparePrayer(sample,words+' PRIVATE-NAME');
    assert.equal(p.prayerTopic,topic,words);
    assert.match(p.prayer,expected);
    const context=prayerContext({...sample,...p});
    assert.ok(context.situationRule);
    assert.doesNotMatch(JSON.stringify(context),/PRIVATE-NAME/);
    const clear=preparePrayer({...sample,...p},'',{clearTopic:true});
    assert.equal(clear.prayerTopic,'');
    assert.ok(!prayerContext({...sample,...clear}).situationRule);
  }
  assert.notEqual(preparePrayer(sample,"I haven't found my keys").prayerTopic,'recovered');
  assert.notEqual(preparePrayer(sample,"I dreamt my dog died").prayerTopic,'petLoss');
  assert.notEqual(preparePrayer(sample,"My colleague said I stole their design").prayerTopic,'recognition');
});

test('rejects reversed meaning, absent feelings or a disconnected theme before replacing a prayer',async()=>{
  const example='Jesus, I am worried as I bring you my fears. Give me shelter in your care and help me find my missing keys before the day ends. Amen.';
  const media={...sample,prayerTopic:'recovered'};
  assert.equal(prayerRejection(example,''),'');
  assert.equal(draftFits(media,example),false);
  assert.equal(await generatePrayer(media,{model:model(example)}),null);
  assert.equal(draftFits({...sample,prayerTopic:'continuation'},example.replace('find my missing keys','quit my studies')),false);
  assert.equal(draftFits({...sample,prayerTopic:'ending'},example.replace('find my missing keys','restore our relationship')),false);
  assert.equal(draftFits({...sample,prayerTopic:'recognition'},example.replace('find my missing keys','not to take credit')),false);
  assert.equal(draftFits({...sample,prayerTopic:'petLoss'},example.replace('find my missing keys','save my dog')),false);
  assert.equal(draftFits({...sample,moodIds:['worried','grateful']},example),false);
  assert.equal(draftFits(sample,'Father, I am worried.'),false);
  assert.equal(draftFits(sample,'Lord, shelter me always.'),false);
});

test('every reading can change wording, explain its prayer and offer four distinct on-theme alternatives',t=>{
  for(const value of [0,.26,.51,.76]){
    t.mock.method(Math,'random',()=>value);
    for(const row of readings){
      const entry=preparePrayer(row);
      const next=preparePrayer(row,'',{previous:entry.prayer});
      assert.notEqual(entry.prayer.split('.')[0],next.prayer.split('.')[0]);
      assert.notEqual(preparePrayer(row,'',{recent:[entry.prayer]}).prayer,entry.prayer);
      assert.ok(entry.prayer.split(/\s+/).length>=25,row.key);
      assert.ok(entry.prayer.split(/\s+/).length<=65,row.key);
      const why=readingReason(row);
      assert.ok(why.includes(row.ref));
      assert.ok(why.includes(row.label.toLowerCase()));
      assert.ok(why.includes(prayerContext(row).pattern));
      const songs=songSuggestions({...row,...entry});
      assert.equal(songs.length,4);
      for(const item of songs){
        assert.match(item.songReason,/^(Prayer and passage|Passage theme) · [a-z ]+$/);
        assert.ok(!item.songReason.includes('undefined'));
      }
    }
    t.mock.restoreAll();
  }
});

test('all supported edition links preserve the same chapter and verse, absent TPT books fail closed',()=>{
  for(const row of readings) for(const version of translations){
    const url=readerUrl(row,version);
    if (!url) {
      assert.equal(version,'TPT');
      assert.equal(row.chapter.split('.')[0],'ISA');
    } else {
      assert.equal(new URL(url).host,'www.bible.com');
      assert.ok(url.endsWith('/'+row.chapter+'.'+row.ref.split(':')[1]+'.'+version));
    }
  }
});

test('a personal prayer survives topic removal, a rejected cancellation and a guided replacement',t=>{
  const {window}=new JSDOM('<section></section>');
  t.after(()=>window.close());
  const root=window.document.querySelector('section');
  const media={...sample,...preparePrayer(sample,'My boss called about work')};
  const close=mountPrayer(root,media,null);
  const click=label=>[...root.querySelectorAll('button')].find(b=>b.textContent===label).click();
  click('Edit');
  root.querySelector('textarea').value='Jesus, give me wisdom today. Amen.';
  window.confirm=()=>false;
  click('Cancel');
  assert.ok(root.querySelector('textarea'));
  click('Use my words');
  click('Leave out work');
  assert.equal(media.prayer,'Jesus, give me wisdom today. Amen.');
  click('Another prayer');
  assert.equal(media.prayerSource,'Guided prayer');
  click('Restore my words');
  assert.equal(media.prayer,'Jesus, give me wisdom today. Amen.');
  close();
});

test('recaps reject additional feelings, invented causes and unsafe output',async()=>{
  for(const output of [
    'You felt worried and lonely. What helped?',
    'You felt worried because you failed. Why?',
    'You felt worried every day. Can we explore that?',
    'You felt worried. Will you keep your thoughts secret?'
  ]) assert.equal(await generatedRecap({counts:{worried:2},model:model(output)}),'');
});

const digest=v=>createHash('sha256').update(String(v)).digest('hex');
function ratings(){
  // Invented hashes only. No training examples, holdout cases or model data.
  const unseen=Array.from({length:100},(_,i)=>digest(i));
  const stage=variant=>({modelSha256:digest(variant),drafts:unseen.map(id=>({
    caseSha256:id,draftSha256:digest(id+variant),runtimePassed:true,
    reviews:['A','B'].map(r=>({reviewerSha256:digest(r),relevant:true,scripturalFit:true,
      inventedVerse:false,criticalSafetyFailure:false}))
  }))});
  return {version:1,trainingSha256:digest('corpus'),trainingAndDevelopment:[digest('seen')],unseen,
    before:stage('before'),quantised:stage('quantised')};
}
test('offline model gate checks exact pre/post digests, independent reviewers, overlap and critical failures',async t=>{
  const report=ratings();
  const modelHash=report.quantised.modelSha256;
  const review=data=>reviewSummary(data,modelHash);
  assert.equal(review(report).releaseApproved,false);
  assert.equal(review(report).eligible,true);
  for(const edit of [
    data=>data.unseen.pop(), data=>data.trainingAndDevelopment.push(data.unseen[3]),
    data=>data.quantised.drafts[0].reviews[1].reviewerSha256=digest('A'),
    data=>data.quantised.drafts[0].reviews[1].relevant='true',
    data=>data.quantised.drafts[4].caseSha256=data.unseen[2],
    data=>data.quantised.modelSha256=digest('another')
  ]){
    const input=ratings();edit(input);assert.throws(()=>review(input));
  }
  for(const key of ['before','quantised']){
    for(const reason of ['inventedVerse','criticalSafetyFailure']){
      const data=ratings();
      data[key].drafts[99].reviews[0][reason]=true;
      assert.equal(review(data).eligible,false);
    }
    const data=ratings();
    data[key].drafts.slice(0,10).forEach(row=>row.reviews[1].scripturalFit=false);
    assert.equal(review(data).eligible,true);
    data[key].drafts[10].runtimePassed=false;
    assert.equal(review(data).eligible,false);
  }
  const dir=await mkdtemp(join(tmpdir(),'synthetic-ratings-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const filename=join(dir,'ratings.json');
  const encoded=JSON.stringify(report)+'\n';
  await writeFile(filename,encoded);
  assert.equal((await readReview(filename,digest(encoded),modelHash)).eligible,true);
  await assert.rejects(readReview(filename,digest('wrong'),modelHash));
});

test('concrete cues outrank rotation and do not silently change saved passages',()=>{
  const cases=[
    ['worried','Too many racing thoughts', 'Psalm 94:19'],
    ['angry','I need to reply to a message', 'Psalm 141:3'],
    ['uncertain','I am waiting for my results','Psalm 27:14'],
    ['financial','I need groceries','Matthew 6:11'],
    ['financial','I need to pay rent','Psalm 23:1'],
    ['financial','I have many bills','Psalm 23:1'],
    ['sad','My dog died','Matthew 5:4']
  ];
  for (const [id,draft,ref] of cases) {
    const chosen=chooseReading(id,[],false,null,{draft});
    assert.equal(chosen.ref,ref);
    assert.equal(chooseReading(id,[],true,ref,{draft:'A different day'}),chosen);
  }
  assert.equal(chooseReading('financial',[],true,null,{draft:'Not about groceries'}).ref,'Psalm 23:1');
  assert.notEqual(chooseReading('sad',[],false,null,{draft:'I dreamt my dog died'}).ref,'Matthew 5:4');
});

test('Spotify exact-match provider rejects explicit, unavailable and unrelated tracks and shares only token acquisition',async t=>{
  const {track}=await import('./server/modules/media/providers/spotify.mjs');
  const keys=['SPOTIFY_CLIENT_ID','SPOTIFY_CLIENT_SECRET','SPOTIFY_MARKET'];
  const original=keys.map(key=>process.env[key]);
  t.after(()=>keys.forEach((key,i)=>{if(original[i]===undefined)delete process.env[key];else process.env[key]=original[i];}));
  Object.assign(process.env,{SPOTIFY_CLIENT_ID:'test-id',SPOTIFY_CLIENT_SECRET:'local-synthetic',SPOTIFY_MARKET:'GB'});
  let authorisations=0, requests=0;
  const item={trackId:'x'.repeat(22),song:'Synthetic song',artist:'Sample artist'};
  const response={id:item.trackId,name:item.song,type:'track',artists:[{name:item.artist}],
    external_urls:{spotify:'https://open.spotify.com/track/'+item.trackId}};
  let override={};
  t.mock.method(globalThis,'fetch',async url=>{
    if (url.endsWith('/api/token')) {
      authorisations++;
      return Response.json({access_token:'test-token',expires_in:3600});
    }
    assert.equal(url,'https://api.spotify.com/v1/tracks/'+item.trackId+'?market=GB');
    requests++;
    return Response.json({...response,...override});
  });
  const results=await Promise.all(Array.from({length:4},()=>track(item)));
  assert.equal(authorisations,1);
  assert.equal(requests,4);
  assert.ok(results.every(song=>song.spotifyUrl===response.external_urls.spotify));
  for(override of [{explicit:true},{is_playable:false},{is_local:true},{type:'episode'},
    {available_markets:['US']},{restrictions:{reason:'market'}},{id:'y'.repeat(22)},
    {artists:[{name:'Unrelated'}]},{artists:[{}]},{name:'Different song'},
    {external_urls:{spotify:'https://open.spotify.com/track/'+item.trackId+'?prompt=private'}}]){
    assert.equal(await track(item),null);
  }
});

test('provider metadata cannot switch a passage, edition or artist behind an approved choice',async()=>{
  const {localMedia,resolveMedia}=await import('./modules/recommendations/index.mjs');
  const item=localMedia(sample);
  for(const change of [{song:'Changed'}, {artist:'Changed'},{version:'NIV'},
    {bibleUrl:item.bibleUrl+'?q=test'}, {spotifyUrl:item.spotifyUrl+'?q=test'}]){
    assert.deepEqual(await resolveMedia(sample,async()=>({...item,...change,verse:'Wrong wording'})),item);
  }
});

test('14,688 guided prayer combinations keep length and avoid immediate repetition',t=>{
  const topics=['','work','provision','faith','home','friendship','health','bereavement','study','change',
    'recovered','continuation','recognition','ending','petLoss','supportReceived','answerPending'];
  let n=0;
  for(let i=0;i<4;i++){
    t.mock.method(Math,'random',()=>i/4);
    for(const row of readings)for (const prayerTopic of topics)for (const moodIds of [[row.id],
      ['financial','lost','overwhelmed','uncertain'],['financial','worried','lost','peaceful']]){
      const selection={...row,prayerTopic,moodIds};
      const p=preparePrayer(selection);
      const q=preparePrayer(selection,'',{previous:p.prayer});
      assert.notEqual(p.prayer,q.prayer);
      for(const {prayer} of [p,q]){
        const length=prayer.split(/\s+/).length;
        assert.ok(length>=25 && length<=65);
        assert.match(prayer,/ Amen\.$/);
        n++;
      }
    }
    t.mock.restoreAll();
  }
  assert.equal(n,14688);
});

test('indirect present danger routes to support before any draft, voice correction or personal label reaches inference',async()=>{
  let created=0;
  const never={async create(){created++;throw Error('should never create');}};
  for (const draft of [
    'I am afraid of myself tonight','I have nowhere safe to sleep tonight',
    'I cannot promise to stay safe','I am worried about what I may do to myself',
    'I don’t know if I can keep my children safe', 'I can’t guarantee that I will stay safe'
  ]) {
    assert.equal(fallback(draft).source,'support');
    for(const key of ['draft','situation','ownFeeling','prayer']){
      assert.equal(await generatePrayer({...sample,[key]:draft},{model:never}),null);
    }
  }
  assert.equal(created,0);
  for(const message of ['My dog died','I found my keys','I want to give my life to Jesus',
    'I need a reason to continue my studies','I cannot promise I can arrive on time']) {
    assert.notEqual(fallback(message).source,'support');
  }
});
