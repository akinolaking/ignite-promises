// Retain only image bytes necessary for display; strip PNG textual/EXIF and
// JPEG APP/COM metadata. Never accept SVG, filenames, URLs or device logs.
export function cleanScreenshot(value,type){
 if(typeof value!=='string'||value.length>90000||!['image/png','image/jpeg'].includes(type)||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 const b=Buffer.from(value,'base64');
 if(b.toString('base64')!==value||b.length>67500||b.length<8)return null;
 if(type==='image/png'){
  if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return null;
  const chunks=[b.subarray(0,8)];let cursor=8,seenHeader=false,seenData=false;
  while(cursor+12<=b.length){
   const size=b.readUInt32BE(cursor),end=cursor+12+size;if(end>b.length)return null;
   const id=b.toString('ascii',cursor+4,cursor+8);
   if(!seenHeader){if(id!=='IHDR'||size!==13)return null;const width=b.readUInt32BE(cursor+8),height=b.readUInt32BE(cursor+12);if(!width||!height||width>4096||height>4096)return null;seenHeader=true;}
   if(['IHDR','PLTE','IDAT','IEND','tRNS'].includes(id))chunks.push(b.subarray(cursor,end));
   else if(/^[A-Z]/.test(id))return null;
   if(id==='IDAT')seenData=true;
   if(id==='IEND')return size===0&&end===b.length&&seenData?Buffer.concat(chunks).toString('base64'):null;
   cursor=end;
  }
  return null;
 }
 if(b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)return null;
 const chunks=[b.subarray(0,2)];let cursor=2,scanned=false;
 while(cursor+2<=b.length){
  if(b[cursor]!==255)return null;
  const marker=b[cursor+1];
  if(marker===0xd9)return scanned&&cursor+2===b.length?Buffer.concat([...chunks,b.subarray(cursor)]).toString('base64'):null;
  if(cursor+4>b.length)return null;
  const size=b.readUInt16BE(cursor+2),end=cursor+2+size;if(size<2||end>b.length)return null;
  // Parse successive scan segments as well as the header. Strip APP/COM
  // metadata wherever it occurs, and reject trailing arbitrary data.
  if(marker===0xda){
   scanned=true;
   let scan=end;
   while(scan+1<b.length){
    if(b[scan]!==255){scan++;continue;}
    const next=b[scan+1];
    if(next===0||next>=0xd0&&next<=0xd7){scan+=2;continue;}
    if(next===255){scan++;continue;}
    break;
   }
   if(scan+1>=b.length)return null;
   chunks.push(b.subarray(cursor,scan));cursor=scan;continue;
  }
  if(!(marker>=0xe0&&marker<=0xef)&&marker!==0xfe)chunks.push(b.subarray(cursor,end));
  cursor=end;
 }
 return null;
}
