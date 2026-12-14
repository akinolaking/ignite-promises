// Local-only score and set list. No remote track or music provider enters
// the audio graph. A saved set describes the selection, not the rights.
const scale = {
  still:[0,5,9,7], rise:[5,7,0,9], rest:[9,5,0,7]
};
const trackLimit=20, fileLimit=200*1024*1024, manifestLimit=32000;
const tempos=[60,72,84];
const knownArrangement=([key,tempo])=>typeof key==='string'&&Object.hasOwn(scale,key)&&tempos.includes(tempo);

export function instrumental(key,tempo){
  if(!knownArrangement([key,tempo]))throw Error('Unknown arrangement');
  const rate=22050, beat=60/tempo;
  const count=Math.round(rate*beat*16), bytes=count*2;
  const buffer=new ArrayBuffer(44+bytes), wave=new DataView(buffer);
  const chars=(at,value)=>[...value].forEach((ch,i)=>wave.setUint8(at+i,ch.charCodeAt(0)));
  chars(0,'RIFF');wave.setUint32(4,36+bytes,true);chars(8,'WAVEfmt ');
  wave.setUint32(16,16,true);wave.setUint16(20,1,true);wave.setUint16(22,1,true);
  wave.setUint32(24,rate,true);wave.setUint32(28,rate*2,true);
  wave.setUint16(32,2,true);wave.setUint16(34,16,true);chars(36,'data');
  wave.setUint32(40,bytes,true);
  const f=note=>2*Math.PI*130.81278*2**(note/12);
  const chords=scale[key].map(n=>[n,n+(n===9?3:4),n+7,n+12].map(f));
  for(let i=0;i<count;i++){
    const t=i/rate,q=t/beat,bar=Math.floor(q/4),part=Math.floor(q%4);
    const freqs=chords[bar],age=t-4*bar*beat, noteAge=age-part*beat;
    const swell=Math.min(1,age/.35,(4*beat-age)/.6);
    const bell=Math.min(1,noteAge/.04,(beat-noteAge)/.18)*Math.exp(-2*noteAge);
    const tone=freqs.reduce((sum,a)=>sum+Math.sin(a*age),0)*swell*.08+
      .13*bell*Math.sin(freqs[[2,0,3,1][part]]*2*noteAge);
    wave.setInt16(44+i*2,Math.round(tone*32767),true);
  }
  return new File([buffer],'Promises-'+key+'-'+tempo+'.wav',{type:'audio/wav',lastModified:0});
}

export function studio({app,button,say,active}){
  let list=[],audition=null,probe=null,pending=false,generation=0;
  function clearPreview(){
    if(audition){
      audition.player.pause();audition.player.removeAttribute('src');
      URL.revokeObjectURL(audition.url);audition=null;
    }
    generation++;
    if(probe){
      clearInterval(probe.clock);probe.mic.getTracks().forEach(t=>t.stop());
      probe.context.close().catch(()=>{});probe=null;
    }
    const meter=app.querySelector('[data-check-meter]');
    if(meter)meter.value=0;
  }
  function reset(){clearPreview();list=[];}
  function markup(){
    return `<details style="margin:12px 0"><summary style="cursor:pointer;min-height:44px">Check your microphone</summary>
      <p>Private test. Speak and watch the level. No recording is made.</p>
      <meter min="0" max="1" value="0" data-check-meter aria-label="Microphone level" style="width:100%"></meter>
      ${button('liveCheckMic','Check for 10 seconds','secondary')}
      ${button('livePreviewStop','Stop test','link')}</details>
      <details style="margin-top:14px" data-set-editor><summary style="cursor:pointer;min-height:44px">Play a worship set</summary>
      <label>Add recordings · up to 20<input data-recording type="file" accept="audio/*" multiple></label>
      <details style="margin:14px 0"><summary style="cursor:pointer;min-height:44px">Create an instrumental</summary>
        <label>Chord movement<select data-chords><option value="still">Stillness</option><option value="rise">Lift</option><option value="rest">Rest</option></select></label>
        <label>Tempo<select data-tempo><option>60</option><option>72</option><option>84</option></select></label>
        ${button('liveCompose','Add original instrumental','secondary')}</details>
      <div data-set-list></div>
      ${button('livePreviewStop','Stop preview','link')}
      <details><summary style="cursor:pointer;min-height:44px">Save or reopen this set</summary>
        <p>The list stays on your device. Select the same files before opening a list. Confirm broadcast rights again.</p>
        ${button('liveSaveSet','Download list','secondary')}
        <label>Open list<input type="file" accept=".json,application/json" data-restore-set></label></details>
      <label style="display:block;margin:16px 0"><input data-rights type="checkbox"> I have permission to broadcast every recording in this set.</label>
      <label style="display:block;margin:16px 0"><input data-monitor type="checkbox"> Also play on this device or paired output</label>
      <label style="display:block;margin:16px 0"><input data-local-only type="checkbox"> This device only · no internet broadcast</label>
      <p>For nearby listening, connect your chosen output to the venue transmitter and test it with a receiver. Use one listening route at a time.</p>
      ${button('liveFile','Prepare worship set','secondary')}</details>`;
  }
  const valid=f=>f?.type?.startsWith('audio/')&&f.size>0&&f.size<=fileLimit;
  function add(files,generated){
    if(!files.length||files.some(f=>!valid(f))||files.length+list.length>trackLimit)return say('Select 1–20 audio files up to 200 MB each.');
    clearPreview();
    list.push(...files.map(file=>({file,generated,permitted:!!generated,until:''})));
    changed();
  }
  function changed(){
    const all=app.querySelector('[data-rights]');
    if(all)all.checked=list.length>0&&list.every(row=>row.permitted);
    draw();
  }
  function draw(){
    const parent=app.querySelector('[data-set-list]');
    if(!parent)return;
    parent.replaceChildren();
    for(const [i,row] of list.entries()){
      const item=app.ownerDocument.createElement('section');
      const k=String(i);
      item.style.cssText='border-top:1px solid #c7cedd;padding:12px 0;overflow-wrap:anywhere';
      item.innerHTML=`<b></b>
        <div class="pair">${button('livePreview','Preview','link',k)}
        ${button('liveRemoveTrack','Remove','link',k)}</div>
        <div class="pair">${i?button('liveMoveUp','Move up','secondary',k):''}
        ${i+1<list.length?button('liveMoveDown','Move down','secondary',k):''}</div>
        ${row.generated?'<p>Created here · original instrumental</p>':
          '<label><input type="checkbox" data-permit> Cleared to broadcast</label><label>Permission expires · optional<input type="datetime-local" data-until></label>'}`;
      item.querySelector('b').textContent=(i+1)+'. '+row.file.name;
      if(!row.generated){
        const check=item.querySelector('[data-permit]'),until=item.querySelector('[data-until]');
        check.checked=row.permitted;until.value=row.until;
        check.onchange=()=>{row.permitted=check.checked;app.querySelector('[data-rights]').checked=list.every(r=>r.permitted);};
        until.onchange=()=>{row.until=until.value;};
      }
      parent.append(item);
    }
  }
  function order(k,direction){
    const i=Number(k),n=i+direction;
    if(!list[i]||!list[n])return;
    clearPreview();
    if(direction===0)list.splice(i,1);
    else [list[n],list[i]]=[list[i],list[n]];
    changed();
  }
  async function preview(k){
    if(!list[k]||active())return;
    clearPreview();
    const url=URL.createObjectURL(list[k].file);
    const player=new Audio(url);
    audition={url,player};player.volume=.35;
    const finished=()=>{if(audition?.player===player){clearPreview();say('Preview finished.');}};
    player.onended=player.onerror=finished;
    try{await player.play();if(audition?.player===player)say('Private preview on this device.');}
    catch{finished();}
  }
  async function checkMic(){
    if(active()||pending)return;
    clearPreview();pending=true;
    const request=generation;
    let mic;
    try{
      mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      if(active()||request!==generation||!app.querySelector('[data-check-meter]')){
        mic.getTracks().forEach(t=>t.stop());return;
      }
      const context=new AudioContext();
      probe={context,mic};
      const node=context.createAnalyser();
      context.createMediaStreamSource(mic).connect(node);
      const data=new Uint8Array(node.fftSize),start=Date.now();
      say('Checking microphone privately…');
      probe.clock=setInterval(()=>{
        const meter=app.querySelector('[data-check-meter]');
        if(!meter||Date.now()-start>=10000){clearPreview();say('Microphone test finished.');return;}
        node.getByteTimeDomainData(data);
        meter.value=Math.max(...data.map(n=>Math.abs(n-128)))/128;
      },100);
    }catch{
      mic?.getTracks().forEach(t=>t.stop());
      if(request===generation){clearPreview();say('Check your microphone permission.');}
    }finally{pending=false;}
  }
  function save(){
    if(!list.length)return say('Add a recording or instrumental first.');
    const rows=list.map(({file,generated})=>generated?{generated}:{name:file.name,size:file.size,time:file.lastModified});
    const url=URL.createObjectURL(new Blob([JSON.stringify(rows)],{type:'application/json'}));
    const link=app.ownerDocument.createElement('a');
    link.href=url;link.download='Promises-set.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function restore(file){
    if(!file||file.size<2||file.size>manifestLimit)return say('Select a small Promises set list.');
    clearPreview();
    const request=generation;
    try{
      const rows=JSON.parse(await file.text());
      if(request!==generation||active())return;
      if(!Array.isArray(rows)||!rows.length||rows.length>trackLimit)throw Error();
      const validated=rows.map(row=>{
        if(!row||typeof row!=='object'||Array.isArray(row))throw Error();
        const fields=Object.keys(row);
        if(Object.hasOwn(row,'generated')){
          if(fields.length!==1||!Array.isArray(row.generated)||row.generated.length!==2||!knownArrangement(row.generated))
            throw Error();
          return {generated:row.generated};
        }
        if(fields.length!==3||typeof row.name!=='string'||!row.name||
            !Number.isSafeInteger(row.size)||row.size<1||row.size>fileLimit||!Number.isSafeInteger(row.time))throw Error();
        const f=list.find(r=>!r.generated&&r.file.name===row.name&&r.file.size===row.size&&r.file.lastModified===row.time);
        if(!f)throw Error();
        return {file:f.file};
      });
      const ordered=validated.map(({file,generated})=>generated?
        {file:instrumental(...generated),generated,permitted:true,until:''}:{file,permitted:false,until:''});
      clearPreview();list=ordered;changed();say('Set restored. Review permission for each recording.');
    }catch{if(request===generation&&!active())say('Check the list and select the matching audio files first.');}
  }
  function mount(){
    if(!app.querySelector('[data-set-editor]'))return;
    draw();
    const input=app.querySelector('[data-recording]'),all=app.querySelector('[data-rights]');
    input.onchange=()=>{add([...input.files]);input.value='';};
    all.checked=!!list.length&&list.every(r=>r.permitted);
    all.onchange=()=>{for(const row of list)if(!row.generated)row.permitted=all.checked;draw();};
    app.querySelector('[data-restore-set]').onchange=e=>{restore(e.target.files[0]);e.target.value='';};
  }
  function prepare(){
    const all=app.querySelector('[data-rights]');
    if(!all)return;
    if(!list.length){
      const files=Array.from(app.querySelector('[data-recording]')?.files||[]);
      if(!files.length||files.length>trackLimit||files.some(f=>!valid(f)))return say('Select 1–20 audio files up to 200 MB each.');
      if(!all.checked)return say('Confirm you have permission before sharing.');
      list=files.map(file=>({file,permitted:true,until:''}));
    }
    if(list.some(r=>!r.permitted))return say('Confirm you have permission before sharing.');
    const expires=Math.min(...list.map(r=>r.until?Date.parse(r.until):Infinity));
    if(!(expires>Date.now()))return say('A permission has expired. Review your set first.');
    const local=app.querySelector('[data-local-only]').checked;
    clearPreview();
    return {files:list.map(r=>r.file),expires,local,monitor:local||app.querySelector('[data-monitor]').checked};
  }
  return {reset,clearPreview,markup,mount,prepare,actions:{
    liveCompose:()=>{
      if(active())return;
      const args=[app.querySelector('[data-chords]').value,Number(app.querySelector('[data-tempo]').value)];
      add([instrumental(...args)],args);
    },
    liveRemoveTrack:k=>order(k,0),liveMoveUp:k=>order(k,-1),liveMoveDown:k=>order(k,1),
    livePreview:preview,livePreviewStop:()=>{clearPreview();say('Preview stopped.');},liveCheckMic:checkMic,liveSaveSet:save
  }};
}
