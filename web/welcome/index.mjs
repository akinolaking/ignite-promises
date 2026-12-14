export function welcomeJourney({app,art,brand,button,today,you,options,still=false,guest=()=>true,configured=()=>true}) {
  const panels=[
    ['night','A moment with God.','Begin with a few words about how you feel.'],
    ['purple','Find a prayer for today.','Read a passage, put your prayer into words and discover a song.'],
    ['blue','Make it your own.','Keep a reflection or invite someone to pray with you.']
  ];
  const reduce=still||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const life=new window.AbortController();
  const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:life.signal});
  let index=0,timer,due=0,time=5500,down,held=false,stop=reduce,ignoreTap=false;
  function remember(){try{window.localStorage.setItem('promises.intro','1');}catch{}}
  function arm(){
    clearTimeout(timer);
    if(life.signal.aborted||held||stop||document.hidden||index===2)return;
    due=Date.now()+time;
    timer=setTimeout(()=>show(index+1),time);
  }
  function hold(){if(!held){held=true;clearTimeout(timer);if(due)time=Math.max(100,due-Date.now());}}
  function release(){held=false;arm();}
  function show(i){
    index=i; time=5500;due=0;
    const [scene,title,body]=panels[index];
    app.innerHTML=art(scene)+'<div class="between">'+brand+'<button data-intro="skip">Skip</button></div>'+
      '<div class="intro-indicators" role="group" aria-label="Step '+(i+1)+' of 3">'+panels.map((_,j)=>'<i class="'+(j<=i?'lit':'')+'"></i>').join('')+'</div>'+
      '<div class="centre"><h1>'+title+'</h1><p>'+body+'</p></div><footer><button data-intro="next" class="white">'+(i===2?(guest()?'Continue as guest':'Begin'):'Next')+'</button>'+(i===2&&guest()&&configured()&&options?'<button class="link" data-intro="options">Sign in or create an account</button>':'')+'<button class="link" data-intro="back">'+(i?'Back':'Sign in')+'</button></footer>';
    const heading=app.querySelector('h1');
    heading.tabIndex=-1;
    heading.setAttribute('aria-label','Step '+(i+1)+' of 3. '+title);
    if(stop||!i)heading.focus({preventScroll:true});
    document.documentElement.scrollTop=0;
    arm();
  }
  listen(app,'click',e=>{
    if(ignoreTap&&e.detail!==0){ignoreTap=false;e.preventDefault();return;}
    const cmd=e.target.closest('[data-intro]')?.dataset.intro;
    if(cmd==='skip'||cmd==='next'&&index===2){remember();today();}
    else if(cmd==='options'){remember();options();}
    else if(cmd==='next')show(index+1);
    else if(cmd==='back'){if(index)show(index-1);else {remember();you();}}
  });
  listen(app,'focusin',e=>{if(e.target.closest('button')&&!held){stop=true;clearTimeout(timer);}});
  listen(app,'pointerdown',e=>{if(e.isPrimary===false)return;ignoreTap=false;down=e.clientX;hold();});
  listen(window,'pointerup',e=>{
    if(down===undefined||e.isPrimary===false)return;
    const drift=down-e.clientX;down=undefined;
    if(Math.abs(drift)>55)ignoreTap=true;
    if(ignoreTap)show(Math.max(0,Math.min(2,index+Math.sign(drift))));
    release();
  });
  listen(window,'pointercancel',()=>{down=undefined;release();});
  listen(document,'visibilitychange',()=>{down=undefined;document.hidden?hold():release();});
  listen(window,'blur',()=>{down=undefined;hold();});
  listen(window,'focus',()=>{if(down===undefined)release();});
  listen(document,'keydown',e=>{
    if(document.querySelector('dialog[open]'))return;
    stop=true;clearTimeout(timer);
    if(e.key==='ArrowLeft'&&index)show(index-1);
    if(e.key==='ArrowRight'&&index<2)show(index+1);
  });
  show(0);
  return ()=>{life.abort();clearTimeout(timer);};
}
