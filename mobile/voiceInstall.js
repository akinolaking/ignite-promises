import { File, Paths } from 'expo-file-system';
import { sha256 } from '@noble/hashes/sha256';
import { voicePack, voiceFiles, verifyModel } from './modelPack.mjs';
const {revision:REVISION,name:MODEL,modelBytes:SIZE}=voicePack;
const hasher=()=>sha256.create();
export class VoiceNotice extends Error {}
// The only network operation is a fixed model download, before the mic opens.
/** @param {AbortSignal} signal @param {(message: string) => void} progress */
async function loadModel(signal, progress) {
  const {installed:saved, partial} = voiceFiles({File,Paths});
  if (saved.exists) {
    progress('Checking voice files…');
    try {
      await verifyModel(saved,voicePack,hasher,signal);
      return saved.uri;
    } catch(error) {
      if (signal.aborted) throw error;
      if (error.message !== 'integrity') throw new VoiceNotice('Couldn’t open the voice files. Try again or type instead.');
      saved.delete();
    }
  }
  try {
    progress('Downloading English voice files · 32 MB');
    let last = 0;
    await File.downloadFileAsync(
      `https://huggingface.co/ggerganov/whisper.cpp/resolve/${REVISION}/${MODEL}`,
      partial, {
        signal, idempotent: true,
        onProgress({ bytesWritten }) {
          const percent = Math.min(100, Math.floor(100 * bytesWritten / SIZE));
          if (percent > last) progress(`Downloading English voice files · ${percent}%`);
          last = percent;
        },
      },
    );
    if (signal.aborted || partial.size !== SIZE) throw Error('Incomplete model');
    progress('Checking voice files…');
    await verifyModel(partial,voicePack,hasher,signal);
    await partial.move(saved, { overwrite: true });
    return saved.uri;
  } catch {
    if (partial.exists) partial.delete();
    throw new VoiceNotice('We couldn’t download the voice files. Check your connection and storage, or type instead.');
  }
}


// Only the pinned English speech weights need network access. No microphone
// module, account data, text or recordings participate in the transfer.
let loading;
export function modelPath(signal, progress=()=>{}){
  if(!loading)loading=loadModel(signal,progress).finally(()=>{loading=null;});
  return loading;
}
const preference='promises.voice.removed.v1';
let background;
export function stopAutomaticVoice(store){
  background?.abort();
  return store.setItemAsync(preference,'removed');
}
export async function automaticVoice(store){
  if(loading||background||await store.getItemAsync(preference)==='removed')return;
  const {installed}=voiceFiles({File,Paths});
  if(installed.exists||!(Paths.availableDiskSpace>SIZE+64*1024*1024))return;
  const job=background=new AbortController();
  try{await modelPath(job.signal);}
  finally{if(background===job)background=null;}
}
export function pauseAutomaticVoice(){background?.abort();}
