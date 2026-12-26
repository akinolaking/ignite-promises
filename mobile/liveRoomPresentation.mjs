export function roomMicStatus({scheduled=false,phone='idle',studio=true,mic=null}={}){
  if(scheduled)return {label:'Scheduled',active:false};
  if(['starting','permission'].includes(phone))return {label:'Connecting',active:false};
  if(phone==='test')return {label:'Private mic check',active:false};
  if(phone==='live'&&!studio)return {label:'Mic on',active:true};
  if(phone==='live'&&studio&&mic?.ready&&mic.hasMic&&!mic.muted)return {label:'Mic on',active:true};
  if(phone==='live'&&studio&&mic?.ready&&mic.hasMic)return {label:'Muted',active:false};
  return {label:'Mic off',active:false};
}
export function roomAudioLabel(room,{phone='idle',music='idle'}={}){
  if(room?.scheduled)return 'Scheduled';
  if(phone==='starting'||phone==='permission'||music==='starting')return 'Connecting audio';
  if(phone==='live'||music==='live')return 'Audio connected';
  if(room?.relayActive)return 'Audio source ready';
  return 'Audio off';
}
