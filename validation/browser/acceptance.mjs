// Test a local, anonymous build only. No production data, remote fonts or account credentials.
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { assets } from '../../web/assets.mjs';

// This suite exercises the legacy guest shell, which the production Next
// export intentionally excludes. Build it locally before starting the server.
if (process.env.CI === 'true') await import('../../scripts/build-web.mjs');
const require=createRequire(import.meta.url);
const mime={mjs:'text/javascript',js:'text/javascript',html:'text/html;charset=utf-8',css:'text/css',svg:'image/svg+xml',json:'application/json'};
const folder='validation/browser/results';
await mkdir(folder,{recursive:true});
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname.slice(1);
  if(path==='api/config'||path==='api/media'){
    res.setHeader('Content-Type','application/json');res.end('{}');return;
  }
  const name=path==='j/ABC123'?'Invite.html':path;
  if(!assets.includes(name)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',mime[name.split('.').pop()]||'application/octet-stream');
  res.end(await readFile('public/'+name));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const executablePath=process.env.PROMISES_BROWSER_EXECUTABLE;
const browser=await chromium.launch(executablePath?{executablePath}:{});
const issues=[],report=[];
try{
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    page.setDefaultTimeout(6500);
    page.on('pageerror',err=>issues.push('runtime '+err.message));
    async function inspect(name){
      await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
      const result=await page.evaluate(async()=>{
        const {violations,incomplete}=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}});
        const compact=rows=>rows.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target.join(' '))}));
        const heading=document.querySelector('h1');
        const overflow=document.documentElement.scrollWidth>innerWidth+1;
        const offenders=overflow?[...document.querySelectorAll('body *')].filter(node=>node.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(node=>node.tagName+'#'+node.id+'.'+(node.getAttribute('class')||'')):[];
        return {overflow,offenders,
          font:heading&&getComputedStyle(heading).fontFamily,weight:heading&&getComputedStyle(heading).fontWeight,
          violations:compact(violations),manual:compact(incomplete)};
      });
      report.push({name,width,...result});
      if(result.overflow)issues.push(name+' '+width+' horizontal overflow '+result.offenders.join(','));
      if(result.weight&&Number(result.weight)>500)issues.push(name+' heading too bold');
      for(const v of result.violations)issues.push([name,width,v.id,...v.nodes].join(' '));
      await page.screenshot({path:folder+'/'+width+'-'+name+'.png',fullPage:true,animations:'disabled'});
    }
    for(const [file,name] of [['Website.html','website'],['Console.html','console'],['Cockpit.html','cockpit'],['j/ABC123','invite']]){
      await page.goto(origin+'/'+file);
      await page.locator('h1').first().waitFor();
      await inspect(name);
    }
    assert.equal(await page.locator('#code').inputValue(),'ABC123');
    await page.getByRole('button',{name:'Continue in browser'}).click();
    await page.locator('#live-code').waitFor();assert.equal(await page.locator('#live-code').inputValue(),'ABC123');
    const action=value=>page.locator('[data-act="'+value+'"]');
    await page.goto(origin+'/Promises.html?visit=entry#check-in');
    await page.locator('#app[data-screen=check]').waitFor();
    assert.equal(await page.locator('[data-intro]').count(),0);
    await page.goto(origin+'/Promises.html?visit=help#welcome');
    await page.locator('#app[data-screen=welcome]').waitFor();
    assert.equal(await page.locator('[data-intro]').count(),0);
    await inspect('about');
    await page.goto(origin+'/Promises.html');
    await page.locator('#app[data-screen=today]').waitFor();
    const nav=page.getByRole('navigation',{name:'Main'});
    const mainSections=['Today','Journey','Listen','You'];
    const layout=async()=>page.evaluate(()=>{
      const navigation=document.querySelector('.browser-nav').getBoundingClientRect();
      const content=document.querySelector('.browser-content').getBoundingClientRect();
      return {navRight:navigation.right,navBottom:navigation.bottom,contentLeft:content.left,contentTop:content.top};
    });
    async function verifyNavigation(){
      const boxes=await layout();
      assert.ok(width>=900?boxes.navRight<=boxes.contentLeft+1:boxes.navBottom<=boxes.contentTop+1,JSON.stringify(boxes));
      assert.deepEqual(await nav.getByRole('button').allTextContents(),mainSections);
      assert.equal(await nav.locator('[aria-current="page"]').count(),1);
      const controls=await nav.getByRole('button').evaluateAll(items=>items.map(item=>{
        const {width,height}=item.getBoundingClientRect();
        const label=document.createRange();
        label.selectNodeContents(item.querySelector('span'));
        return {width,height,lines:label.getClientRects().length};
      }));
      assert.ok(controls.every(({width,height})=>width>=44&&height>=44),'Main sections must keep 44 CSS pixel targets');
      assert.ok(controls.every(({lines})=>lines===1),'Main section labels must fit on one line at the tested widths');
    }
    await verifyNavigation();
    await action('check').waitFor();await inspect('today');
    for(const [label,view] of [['Journey','journey'],['Listen','listen'],['You','you']]){
      await nav.getByRole('button',{name:label,exact:true}).click();
      await page.locator('#app[data-screen="'+view+'"]').waitFor();
      assert.equal(await nav.locator('[aria-current="page"]').textContent(),label);
      await verifyNavigation();await inspect(view);
    }
    await nav.getByRole('button',{name:'Today',exact:true}).click();
    await page.goBack();
    await page.locator('#app[data-screen=you]').waitFor();
    assert.equal(await nav.locator('[aria-current="page"]').textContent(),'You');
    await page.goForward();
    await page.locator('#app[data-screen=today]').waitFor();
    await action('voice').click();
    await page.getByRole('button',{name:'Type instead',exact:true}).click();
    await page.locator('#app[data-screen=type]').waitFor();
    await page.getByRole('button',{name:'Back',exact:true}).press('Enter');
    await page.locator('#app[data-screen=today]').waitFor();
    assert.equal(await nav.locator('[aria-current="page"]').textContent(),'Today');
    await action('check').click();await action('type').click();
    assert.equal(await nav.count(),0);
    await page.locator('textarea#words').fill('I am worried and grateful for tomorrow');
    await action('suggest').click();await action('pick').first().waitFor();
    assert.equal(await action('pick').count(),4);
    await action('pick').first().click();await inspect('confirm');
    // Full-page screenshots exposed the bottom CTA covering the fourth card.
    assert.ok(await page.evaluate(()=>{
      const footer=document.querySelector('[data-act=show]').getBoundingClientRect();
      return [...document.querySelectorAll('.choices button,[data-act=all],[data-act=type]')].every(el=>el.getBoundingClientRect().bottom<=footer.top);
    }),'Every choice and correction must precede the reading button without overlap');
    await action('show').click();await action('save').waitFor();await inspect('prayer');
    await action('save').click();
    await page.close();
  }
  for(const width of [320,768]){
    const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
    await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    try{
      await page.goto(origin+'/j/ABC123');
      await page.addStyleTag({content:':root{font-size:200%}'});
      const code=page.locator('#code');
      await code.fill('WWWWWW');
      assert.ok(await code.evaluate(input=>input.scrollWidth<=input.clientWidth+1),
        `The entire invitation code must fit at ${width}px with 200% text`);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),
        `The invitation must reflow at ${width}px with 200% text`);
      assert.ok(await page.getByRole('button',{name:'Continue in browser'}).isVisible());
    }finally{
      await page.close();
    }
  }
}finally{
  await writeFile(folder+'/audit.json',JSON.stringify({issues,report},null,2));
  await browser.close();server.close();
}
for(const issue of issues)console.error('::error::'+issue);
assert.equal(issues.length,0,'Review the browser audit and screenshots');
