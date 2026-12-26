import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const read=file=>readFileSync(file,'utf8');
test('six-fold public landing, 4/4/2/3 carousels, no placeholder product phones',()=>{
 const page=read('site/app/page.tsx');
 for(const id of ['overview','together','rhythm','get'])assert.match(page,new RegExp('id="'+id+'"'));
 assert.match(page,/className="fold hero"/);
 assert.match(page,/<Sample\/>/);
 assert.equal((page.match(/\['(?:Today|Scripture and Today|Prayer|Quiet Time)','overview-/g)||[]).length,4);
 assert.equal((page.match(/\['(?:Gatherings|Worship|Prayer support|Explore Faith)','(?:room|worship|care|faith)-bg/g)||[]).length,4);
 assert.equal((page.match(/\['(?:Spiritual rhythms|Prayer journey)','(?:rhythm|journey)-bg/g)||[]).length,2);
 assert.match(page,/names=\{\['Download','Offline access','Privacy'\]\}/);
 assert.doesNotMatch(page,/screen-today|screen-prayer|Handsets|device/);
 assert.match(page,/href="\/join"/);
 assert.match(page,/id="app"/);
});
test('the artwork URLs resolve to local assets, private check-in stays local and live hash compatibility remains',()=>{
 const css=read('site/app/public-site.css'),sample=read('site/components/landing/Sample.tsx');
 for(const name of [...new Set(Array.from(css.matchAll(/url\((\/artwork\/[^)]+)\)/g),m=>m[1]))])assert.ok(existsSync('site/public'+name),name);
 for(const mood of ['worried','sad','tired','peaceful','grateful'])assert.ok(existsSync('site/public/artwork/mood-'+mood+'.webp'));
 assert.match(sample,/location\.hash\.match/);
 assert.match(sample,/https:\/\/live\.mypromises\.xyz\/j\//);
 assert.match(sample,/aria-pressed/);assert.match(sample,/aria-expanded/);
 assert.doesNotMatch(sample,/localStorage|sessionStorage|fetch\(|sendBeacon/);
});
test('support and legal pages preserve original terms source/licensing and dynamically source release metadata',()=>{
 const support=read('site/components/landing/Support.tsx'),notice=read('site/components/Notice.tsx'),release=read('site/components/landing/release.ts');
 for(const slug of ['about','help','download','accessibility','safeguarding','bible-licensing','privacy','terms']){
  assert.ok(existsSync('site/app/'+slug+'/page.tsx'));assert.ok(support.includes('href="/'+slug+'"'));
 }
 assert.match(notice,/operations-notices\.html/);
 assert.match(read('site/components/BibleLicenses.tsx'),/bibleLicenseRows/);
 assert.match(release,/current\.json/);assert.match(release,/androidBuild\+'\.json'/);
 assert.match(release,/manifest\.versionCode!==androidBuild/);
 assert.match(support,/androidSha/);assert.match(support,/previousBuilds\.map/);
 assert.doesNotMatch(support,/subscribe|upgrade|Pro plan/i);
});
