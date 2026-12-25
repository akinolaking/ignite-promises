import {readings,loadChapter} from '../modules/recommendations/index.mjs';
import {chapterText} from '../server/modules/media/providers/chapters.mjs';
export async function readChapter(selection,version,request){
  if(version!=='WEB')return null;
  const item=readings.find(r=>r.id===selection?.id&&r.ref===selection?.ref);
  if(!item)return null;
  return chapterText(item)??loadChapter(selection,version,request);
}
