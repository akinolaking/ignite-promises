const listeningLimitMs=900000;

// Only system picker grants. No URLs from another member, a link or a room.
// The picker grants access to each document; never copy the library or upload it.
export function selectedAudio(result) {
  const unique=new Map();
  for(const file of result?.canceled?[]:result?.assets||[]){
    if(!/^(?:file:\/\/\/|content:\/\/[^/]+\/)/.test(file.uri)||file.mimeType&&!file.mimeType.startsWith('audio/'))continue;
    unique.set(file.uri,{uri:file.uri,title:file.name?.replace(/\.[^.]+$/,'')||'Audio'});
  }
  return [...unique.values()];
}

// Reserve the full measured duration of a track before allowing playback.
// An unknown duration, stream or oversized track cannot bypass the limit.
export function privateQueue(files,create,update) {
  let index=0,remaining=listeningLimitMs,player,subscription,timer,playing=false,ready=false;
  let closed=false,skipped=0;
  function view(message=''){
    if(!closed)update({index,playing,ready,message,remaining,skipped,position:player?.currentTime||0,duration:player?.duration||0,title:files[index]?.title});
  }
  function release(){
    const previous=player;
    player=null;playing=false;ready=false;
    clearTimeout(timer);
    subscription?.remove();subscription=null;
    try{previous?.pause();}catch{}
    try{previous?.clearLockScreenControls?.();}catch{}
    try{previous?.remove();}catch{}
  }
  function load(){
    release();
    if(closed)return;
    if(index>=files.length||!remaining){
      index=files.length;
      return view(remaining===listeningLimitMs?'Choose audio files that fit within 15 minutes.':'Listening finished');
    }
    view('Opening song…');
    function advance(skip=false){
      if(skip)skipped++;
      index++;load();
    }
    try{
      const p=player=create(files[index].asset??{uri:files[index].uri},{updateInterval:250});
      const status=s=>{
        if(closed||p!==player)return;
        if(s.playbackState==='error')return advance(true);
        if(ready&&s.didJustFinish)return advance();
        if(!ready&&s.isLoaded&&s.duration>0){
          const ms=Math.ceil(s.duration*1000);
          if(!Number.isSafeInteger(ms)||ms>remaining)return advance(true);
          clearTimeout(timer);remaining-=ms;ready=true;
          try{p.setActiveForLockScreen?.(true,{title:files[index].asset?files[index].title:'Your music',artist:'Promises'});}catch{}
          try{p.play();playing=true;view();}catch{advance(true);}
        }else if(ready&&!s.isBuffering){playing=s.playing;view();}
      };
      timer=setTimeout(()=>{if(p===player&&!ready)advance(true);},12000);
      subscription=p.addListener('playbackStatusUpdate',status);
      if(p.currentStatus?.isLoaded)status(p.currentStatus);
    }catch{release();timer=setTimeout(()=>advance(true),0);}
  }
  load();
  return {
    toggle(){
      if(!ready||closed)return;
      const next=!playing;
      if(next)player.play();else player.pause();
      playing=next;view();
    },
    next(){if(!closed&&files[index]){index++;load();}},
    close(){closed=true;release();}
  };
}
