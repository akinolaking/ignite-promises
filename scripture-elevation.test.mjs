import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {books,bookCodes,editions,editionBible,chapterRows,validVerse,passage,verseSearch,nextChapter,verseRef,referenceArray} from './modules/scripture/index.mjs';
import manifests from './modules/scripture/packs/manifest.mjs';
import {makeScriptureStore,migrateLegacy,updateMarks,marksFor,shareMessage,addRecent,savedPassageMetadata,normalizeState} from './mobile/scriptureState.mjs';
import {eraseScriptureLibrary} from './mobile/scriptureStorage.mjs';
import {scriptureKey,libraryKey,bookmarkKey} from './mobile/bookmark.mjs';
import {resolveScripture,localEditionChapter} from './mobile/scriptureMoment.mjs';
import {chooseReading,localMedia} from './modules/recommendations/index.mjs';
import {snapshot,saveEntry,savePreferences} from './modules/journey/index.mjs';
import {confirmedEntry,preferences} from './server/modules/journey/service.mjs';
import {moods} from './modules/recommendations/index.mjs';
import {licensedPassage,entitlementStatus,approvedOnlineEdition,passage as providerPassage} from './server/modules/media/providers/youversion.mjs';
import {mediaService} from './server/modules/media/service.mjs';

const hash=path=>createHash('sha256').update(readFileSync(new URL(path,import.meta.url))).digest('hex');
test('all pinned packs match manifest, 66 books, 1,189 navigable chapters, source numbering and omitted-verse identities',()=>{
  const expected={BSB:31086,WEB:31098,LSV:31104,FBV:31104};
  for(const edition of Object.keys(editions)){
    const bible=editionBible(edition),manifest=manifests[edition];
    assert.deepEqual(Object.keys(bible),bookCodes);assert.equal(Object.values(bible).flat().length,1189);
    assert.equal(Object.values(bible).flat(2).length,expected[edition]);
    let prev=null;const omitted=[];
    for(let i=0;i<bookCodes.length;i++)for(let c=0;c<bible[bookCodes[i]].length;c++){
      const rows=chapterRows(edition,[i,c]);assert.ok(rows.length);assert.deepEqual(nextChapter(edition,[i,c],-1),prev);
      if(prev)assert.deepEqual(nextChapter(edition,prev,1),[i,c]);prev=[i,c];
      let last=0;for(const [n,text] of rows){assert.ok(n>last);last=n;assert.equal(validVerse(edition,[i,c,n]),!!text);if(!text)omitted.push([bookCodes[i],c+1,n]);}
    }
    assert.equal(nextChapter(edition,prev,1),null);
    if(manifest){assert.deepEqual(omitted,manifest.omittedVerses);for(const [p,sha] of Object.entries(manifest.files))assert.equal(hash('./modules/scripture/packs/'+edition.toLowerCase()+'/'+p),sha);assert.equal(hash('./modules/scripture/packs/'+edition.toLowerCase()+'/source-notice.html'),manifest.noticeSha256);}
    else assert.equal(omitted.length,0);
    assert.deepEqual(verseSearch(edition,'John 3:16'),[[42,2,16]]);
    assert.equal(verseSearch(edition,'John 500:1').length,0);
    assert.ok(verseSearch(edition,'God').length>0);
  }
  assert.equal(Object.hasOwn(editions,'NKJV'),false);assert.equal(passage('NKJV',{book:'JHN',chapter:3,start:16}),null);
  assert.equal(passage('FBV',{book:'MAT',chapter:17,start:21}),null);
  assert.equal(passage('FBV',{book:'MAT',chapter:17,start:20,end:22}),null);
  assert.notEqual(passage('BSB',{book:'JHN',chapter:3,start:16}).text,passage('LSV',{book:'JHN',chapter:3,start:16}).text);
});

test('private library migration, marks, two-edition identity, sharing without private notes, interrupted save recovery, erasure and isolation',async()=>{
  const values=new Map();let fail=false;
  const store={get:async k=>values.get(k),set:async(k,v)=>{if(fail&&k.includes('.B.'))throw Error('interrupted');assert.ok(Buffer.byteLength(v)<=1600);values.set(k,v);},remove:async k=>{values.delete(k);}};
  values.set(libraryKey('member1'),JSON.stringify({saved:[[42,2,16]],recent:[[18,55,3]]}));
  const reader=makeScriptureStore('member1',store),other=makeScriptureStore('member2',store);
  const migrated=await reader.load();assert.equal(migrated.edition,'BSB');assert.equal(migrated.onlinePreferred,true);assert.equal(migrated.marks.length,1);assert.equal(migrated.marks[0].ref.edition,'WEB');
  assert.equal((await other.load()).marks.length,0);
  const r=verseRef('BSB',[42,2,16]),r2=verseRef('BSB',[42,2,17]);
  let value=updateMarks({...migrated,edition:'BSB',editionChosen:true},[r,r2],{saved:true,note:'my private note 🌱',colour:'amber',emoji:'🙏'}).state;
  assert.equal(value.marks.length,3);value=addRecent(value,r);await reader.save(value);
  assert.equal((await reader.load()).edition,'BSB');
  values.set(bookmarkKey('member1'),'saved');const metadata=await savedPassageMetadata('member1',store);assert.equal(metadata.length,4);assert.ok(metadata.some(m=>m.ref==='Psalms 56:3'&&m.edition==='WEB'));assert.doesNotMatch(JSON.stringify(metadata),/private note|colour|emoji/);assert.deepEqual(await savedPassageMetadata('',store),[]);assert.equal(marksFor(await reader.load(),r).note,'my private note 🌱');assert.equal(marksFor(await reader.load(),r2).emoji,'🙏');
  const shared=shareMessage([r,r2]);assert.match(shared,/John 3:16 \(BSB\)/);assert.match(shared,/Public domain/);assert.doesNotMatch(shared,/my private note/);
  assert.match(shareMessage([verseRef('LSV',[42,2,16])]),/Covenant Press.*CC BY-SA/);
  assert.equal(shareMessage([r,verseRef('LSV',[42,2,16])]),'');
  fail=true;const changed=updateMarks(value,[r],{note:'new secret'}).state;await assert.rejects(reader.save(changed),/interrupted/);
  assert.equal(marksFor(await reader.load(),r).note,'my private note 🌱');fail=false;
  await reader.save(changed);assert.equal(marksFor(await reader.load(),r).note,'new secret');
  await other.save(migrateLegacy());await eraseScriptureLibrary('member1',store);
  assert.equal([...values.keys()].some(k=>k.startsWith(scriptureKey('member1'))),false);assert.ok(values.has(scriptureKey('member2')));
  assert.ok(values.has(libraryKey('member1')),'migration preserves independent old data');
  assert.equal(referenceArray({...r,revision:'unsupported'}),null);
  const previousRef={...r,revision:'Older approved source'};const retained=normalizeState({marks:[{ref:previousRef,note:'Keep original note',saved:true}],recent:[previousRef]});assert.equal(retained.marks[0].note,'Keep original note');assert.equal(retained.recent.length,1);assert.equal(shareMessage([previousRef]),'');
  assert.equal(referenceArray({...r,chapter:'3'}),null);
});

test('new recommendation, offline chapter and saved context preserve actual edition separate from Bible.com choice',async()=>{
  const original=localMedia(chooseReading('worried',[],undefined,'Psalm 46:1'));
  const value=resolveScripture(original,'LSV');assert.equal(value.version,'LSV');assert.equal(value.ref,original.ref);assert.notEqual(value.verse,original.verse);
  assert.equal(localEditionChapter(value).version,'LSV');assert.equal(localEditionChapter(value).rows.length,11);
  const context=snapshot({...value,prayerSource:'Guided prayer',moodIds:['worried']},'NKJV');
  assert.equal(context.translation,'NKJV');assert.equal(context.scriptureEdition,'LSV');
  const data={moodId:'worried',day:'2026-12-26',ref:value.ref,context};
  let sent;await saveEntry([],data,async(path,method,body)=>{sent=body;return body;});assert.deepEqual(sent.context,context);
  assert.deepEqual(confirmedEntry(data,moods).context,context);
  assert.throws(()=>confirmedEntry({...data,context:{...context,scriptureEdition:'NKJV'}},moods));
  const old=resolveScripture(original,'LSV','unavailable revision');assert.equal(old.version,'WEB');assert.match(old.scriptureUnavailable,/Saved LSV revision/);
  assert.deepEqual(preferences({scriptureEdition:'BSB'}),{scriptureEdition:'BSB'});
  assert.throws(()=>preferences({scriptureEdition:'NKJV'}));
  assert.deepEqual(await savePreferences({scriptureEdition:'FBV'},async(_,__,body)=>body),{scriptureEdition:'FBV'});
});

test('free-app licence explicit edition gates deny NKJV by default and avoid any provider call; validated approved fixture is display only',async t=>{
  let calls=0;t.mock.method(globalThis,'fetch',async url=>{calls++;return Response.json(url.includes('/passages/')?{id:'JHN.3.16',reference:'John 3:16',content:'Synthetic licensed fixture'}:{id:114,localized_abbreviation:'NKJV',copyright:'Synthetic licence attribution'});});
  const base={YVP_APP_KEY:'fixture',VERCEL:'1'};
  assert.equal(await licensedPassage('NKJV','JHN.3.16',base),'missing_config');
  assert.equal(await licensedPassage('NKJV','JHN.3.16',{...base,PROMISES_SCRIPTURE_V2:'true',YVP_FREE_APP_APPROVED:'true',YVP_APPROVED_BIBLE_IDS:'206'}),'missing_config');
  assert.equal(await providerPassage('JHN.3.16',base),'missing_config');assert.equal(calls,0);
  const approved={...base,PROMISES_SCRIPTURE_V2:'true',YVP_FREE_APP_APPROVED:'true',YVP_APPROVED_BIBLE_IDS:'114'};
  assert.equal(await licensedPassage('NKJV','JHN.3.19-16',approved),null);assert.equal(calls,0);
  const result=await licensedPassage('NKJV','JHN.3.16',approved);assert.equal(calls,2);assert.equal(result.version,'NKJV');assert.equal(result.offline,false);assert.equal(result.shareAllowed,false);assert.equal(result.presentationAllowed,false);
  const service=mediaService({providers:{licensedPassage:async()=>result},policy:async()=>({scripture:true})});
  await assert.rejects(service.online('NKJV','JHN.3.16',{userId:'member',proEnabled:true}));
  assert.deepEqual(await service.online('NKJV','JHN.3.16',{userId:'member',proEnabled:false}),result);
});


test('staging entitlement probe reads only catalogue metadata, gated and signed-in, distinguishing 403 from unknown',async t=>{
  let status=200,calls=0;
  t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'fetch',async url=>{calls++;assert.equal(url,'https://api.youversion.com/v1/bibles/114');return Response.json({id:114,localized_abbreviation:'NKJV',copyright:'Not returned to caller'}, {status});});
  const base={YVP_APP_KEY:'fixture',PROMISES_SCRIPTURE_ENTITLEMENT_CHECK:'true'};
  assert.equal(await entitlementStatus('NKJV',base),'missing_config');assert.equal(calls,0);
  const env={...base,VERCEL_ENV:'preview'};
  assert.deepEqual(await entitlementStatus('NKJV',env),{edition:'NKJV',available:true});
  status=403;assert.deepEqual(await entitlementStatus('NKJV',env),{edition:'NKJV',available:false});
  status=401;await assert.rejects(entitlementStatus('NKJV',env),/could not be determined/);
  const service=mediaService({providers:{entitlementStatus:async()=>({edition:'NKJV',available:true,copyright:'not returned'})}});
  await assert.rejects(service.entitlement('NKJV',null));
  assert.deepEqual(await service.entitlement('NKJV',{userId:'fixture',proEnabled:false}),{edition:'NKJV',available:true});
});


test('approved online-only metadata and chapter retrieval require separate approval; no unlicensed provider call',async t=>{
  let calls=[];
  t.mock.method(globalThis,'fetch',async url=>{calls.push(url);return Response.json(url.includes('/passages/')?{id:'JHN.3',reference:'John 3',content:'Synthetic approved chapter text'}:{id:114,localized_abbreviation:'NKJV',copyright:'Synthetic publisher notice'});});
  const base={YVP_APP_KEY:'fixture'};
  assert.deepEqual(await approvedOnlineEdition('NKJV',base),{edition:'NKJV',available:false,onlineOnly:true});assert.equal(calls.length,0);
  const approved={...base,PROMISES_SCRIPTURE_V2:'true',YVP_FREE_APP_APPROVED:'true',YVP_APPROVED_BIBLE_IDS:'114'};
  assert.deepEqual(await approvedOnlineEdition('NKJV',approved),{edition:'NKJV',available:true,onlineOnly:true});
  const result=await licensedPassage('NKJV','JHN.3',approved);
  assert.equal(result.reference,'John 3');assert.equal(result.offline,false);assert.equal(result.shareAllowed,false);assert.equal(result.presentationAllowed,false);
  assert.ok(calls.some(url=>url.endsWith('/JHN.3?format=text')));
  const service=mediaService({providers:{approvedOnlineEdition:async()=>({edition:'NKJV',available:true,extra:'private'})}});
  assert.deepEqual(await service.onlineAccess('NKJV',{userId:'fixture',proEnabled:false}),{edition:'NKJV',available:true,onlineOnly:true});
  assert.deepEqual(await service.onlineAccess('NKJV',{userId:'fixture',proEnabled:true}),{edition:'NKJV',available:false,onlineOnly:true});
});

import {parseOnlineReference,bibleMode} from './mobile/scriptureOnline.mjs';
import {bibleLicenseRows} from './modules/scripture/editions.mjs';
test('new online preference is independent of the explicit offline edition and historical WEB identities',async()=>{
  const defaulted=normalizeState({edition:'WEB',editionChosen:false,onlinePreferred:false});
  assert.equal(defaulted.edition,'BSB');assert.equal(defaulted.onlinePreferred,true);
  const chosen=normalizeState({edition:'FBV',editionChosen:true,onlinePreferred:false,onlinePreferenceChosen:true});
  assert.equal(chosen.edition,'FBV');assert.equal(chosen.onlinePreferred,false);
  assert.equal(bibleMode({onlineAvailable:true}),'NKJV');
  assert.equal(bibleMode({onlineAvailable:false}),'offline');
  assert.equal(bibleMode({onlineAvailable:true,offline:true}),'offline');
  assert.equal(bibleMode({onlineAvailable:true,onlinePreferred:false}),'offline');
  assert.equal(bibleMode({onlineAvailable:true,fixedEdition:true}),'offline');
  assert.deepEqual(parseOnlineReference('1 Corinthians 13:4–5 (ASV)'),{position:[45,12,4],id:'1CO.13.4-5'});
  assert.deepEqual(parseOnlineReference('Psalm 56:3'),{position:[18,55,3],id:'PSA.56.3'});
  assert.equal(parseOnlineReference('My private prayer'),null);
  const guest=makeScriptureStore(null,{}),other=makeScriptureStore(null,{});
  await guest.save({...chosen,edition:'LSV'});assert.equal((await guest.load()).edition,'LSV');assert.equal((await other.load()).edition,'BSB');
  const legal=JSON.stringify(bibleLicenseRows);
  for(const name of ['Berean Standard Bible','Literal Standard Version','Free Bible Version','World English Bible Updated','CC BY-SA 4.0','Thomas Nelson','American Standard Version'])assert.ok(legal.includes(name));
});
