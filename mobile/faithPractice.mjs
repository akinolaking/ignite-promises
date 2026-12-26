import {addPrayer,changePrayer,recordPractice} from './spiritualRhythms.mjs';
export function finishFaithPrayer(state,{id,prayer,note,day,title,save}){
 if(typeof prayer!=='string'||Array.from(prayer).length>500||typeof note!=='string'||Array.from(note).length>400)throw Error('Check your prayer and note.');
 let next=recordPractice(state,'Prayer',day);
 if(save&&(prayer.trim()||note.trim())&&!next.prayers.some(x=>x.id===id)){
  next=addPrayer(next,id,title,prayer,day);
  if(note.trim())next=changePrayer(next,id,{update:note},day);
 }
 return next;
}
