import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {fallback} = await import(process.env.AUT+'/modules/checkin/index.mjs');
const speech = fs.readFileSync(process.env.AUT+'/mobile/speech.js','utf8');
const model=fs.readFileSync('whisper.bin');
assert.ok(speech.includes(createHash('sha256').update(model).digest('hex')));
let pcm, rate;
const AppState = {currentState:'active',addEventListener(){return {remove(){}}}};
class File {exists=true;size=model.length;uri='whisper.bin'}
const Paths={document:''};
const requestRecordingPermissionsAsync = async () => ({granted:true});
const installJsi=async()=>{};
let cnt=0;
async function initWhisper(options) {
 assert.equal(options.filePath, 'whisper.bin');
 assert.equal(options.useGpu, false);
 return {
   release:async()=>{},
   transcribeData(data,{language}) {
     cnt++;
     assert.equal(language,'en');
     const result=execFileSync('python',['asr.py'],{input:new Uint8Array(data),encoding:'utf8'});
     return {promise:Promise.resolve({result,isAborted:false}),stop:async()=>{}};
   }
 };
}
const AudioModule={AudioStream:class{
 addListener(k,fn){this[k]=fn;return {remove(){}}}
 async start(){
   for(let i=0;i<pcm.length;i+=2048){
     this.audioStreamBuffer({data:pcm.buffer.slice(pcm.byteOffset+i,pcm.byteOffset+Math.min(pcm.length,i+2048)),channels:1,sampleRate:rate});
   }
 }
 stop(){}
 release(){}
}};
const listen=eval('(()=>{'+speech.replace(/^import .*$/gm,'').replace('export async function listen','async function listen')+';return listen})()');
const prompts={
 worried:'I feel worried about my family today.',
 grateful:'I am grateful for everyone who helped me last week.',
 sad:'I am grieving for my brother.',
 peaceful:'I feel peaceful after spending time in prayer.',
 tired:'I am exhausted after working all night.',
 angry:'I am still angry about the way they treated me.',
 uncertain:'I am unsure which job to choose.',
 hopeful:'I am hopeful about the future.',
 financial:'I cannot afford the rent this month.',
 lost:'I feel lost and have no direction in life.',
 overwhelmed:'I feel overwhelmed by everything I have to do.',
 lonely:'I feel lonely even when I am at church.',
};
const results=[];
for (const [voice,sampleRate] of [['slt',16000],['awb',44100],['rms',48000]]) {
 rate=sampleRate;
 for (const [target,text] of Object.entries(prompts)){
   pcm=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','flite=text='+text+':voice='+voice,'-af','adelay=250,apad=pad_dur=0.3','-ac','1','-ar',String(rate),'-f','s16le','pipe:1']);
   let transcript,error;
   await listen({onProgress(){},onReady:stop=>stop(),onText:t=>{transcript=t},onError:e=>{error=e.message},signal:new AbortController().signal});
   const ids=fallback(transcript).options.map(option=>option.id);
   const record={voice,rate,text,transcript,error,target,ids,first:ids[0]===target,
     top3:ids.slice(0,3).includes(target),top4:ids.slice(0,4).includes(target)};
   console.log(JSON.stringify(record));
   results.push(record);
 }
}
pcm=Buffer.alloc(96000);
let silence;
await listen({onProgress(){},onReady:stop=>stop(),onText:t=>{silence=t},onError:e=>{silence=e.message},signal:new AbortController().signal});
console.log(JSON.stringify({silence,transcriptions:cnt,exactTranscripts:results.filter(r=>r.transcript===r.text).length,
  top1:results.filter(r=>r.first).length,top3:results.filter(r=>r.top3).length,top4:results.filter(r=>r.top4).length}));
assert.match(silence,/No clear speech/);
assert.equal(cnt,36);
