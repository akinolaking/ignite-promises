export function welcomeJourney({app,art,brand,button,today,you}) {
  const panels=[
    ['night','A moment with God.','Begin with a few words about how you feel.'],
    ['purple','Find a prayer for today.','Read a passage, put your prayer into words and discover a song.'],
    ['blue','Make it your own.','Keep a reflection or invite someone to pray with you.']
  ];
  const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const life=new window.AbortController();
  const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:life.signal});
  let index=0,timer,due=0,time=5500,down,held=false,stop=reduce;
  function remember(){try{window.localStorage.setItem('promises.intro','1');}catch{}}
  function arm(){
    clearTimeout(timer);
    if(held||stop||document.hidden||index===2)return;
    due=Date.now()+time;
    timer=setTimeout(()=>show(index+1),time);
  }
  function hold(){if(!held){held=true;clearTimeout(timer);if(due)time=Math.max(100,due-Date.now());}}
  function release(){held=false;arm();}
  function show(i){
    index=i; time=5500;
    const [scene,title,body]=panels[index];
    app.innerHTML=art(scene)+'<div class="between">'+brand+'<button data-intro="skip">Skip</button></div>'+
      '<div class="intro-indicators" aria-label="Step '+(i+1)+' of 3">'+panels.map((_,j)=>'<i class="'+(j<=i?'lit':'')+'"></i>').join('')+'</div>'+
      '<div class="centre"><h1>'+title+'</h1><p>'+body+'</p></div><footer><button data-intro="next" class="white">'+(i===2?'Get started':'Next')+'</button><button class="link" data-intro="back">'+(i?'Back':'Sign in')+'</button></footer>';
    if(stop) {const heading=app.querySelector('h1');heading.tabIndex=-1;heading.focus();}
    arm();
  }
  listen(app,'click',e=>{
    const cmd=e.target.closest('[data-intro]')?.dataset.intro;
    if(cmd==='skip'||cmd==='next'&&index===2){remember();today();}
    else if(cmd==='next')show(index+1);
    else if(cmd==='back'){if(index)show(index-1);else {remember();you();}}
  });
  listen(app,'pointerdown',e=>{down=e.clientX;hold();});
  listen(window,'pointerup',e=>{
    if(down===undefined)return;
    const drift=down-e.clientX;down=undefined;
    if(Math.abs(drift)>55)show(Math.max(0,Math.min(2,index+Math.sign(drift))));
    release();
  });
  listen(window,'pointercancel',()=>{down=undefined;release();});
  listen(document,'visibilitychange',()=>document.hidden?hold():release());
  listen(document,'keydown',e=>{stop=true;clearTimeout(timer);
    if(e.key==='ArrowLeft'&&index)show(index-1);
    if(e.key==='ArrowRight'&&index<2)show(index+1);
  });
  show(0);
  return ()=>{life.abort();clearTimeout(timer);};
}
