// Trust root: a reviewed manifest's exact digest, byte count and release
// version in a signed app build. No config, API reply or downloaded model may
// assign this value. Keep null until review and physical-device approval.
export const prayerPackRelease = null;

// Existing English speech model. Kept separate from the optional prayer model.
export const voicePack = Object.freeze({
  revision:'5359861c739e955e79d9a303bcbc70fb988958b1', name:'ggml-tiny.en-q5_1.bin',
  modelBytes:32166155, modelSha256:'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b'
});

export function voiceFiles({File,Paths}) {
  return {
    installed:new File(Paths.document,voicePack.revision+'-'+voicePack.name),
    partial:new File(Paths.cache,voicePack.name+'.part')
  };
}

const base = 'https://models.mypromises.xyz/promises-prayer/';
const digest = /^[0-9a-f]{64}$/;
const version = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;
const rangeSize = 4 * 1024 * 1024;
const hashSize = 256 * 1024;
const reserve = 64 * 1024 * 1024;
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
const validModel = size => Number.isSafeInteger(size) && size >= 200_000_000 && size <= 600_000_000;
const check = signal => { if (signal.aborted) throw Error('paused'); };

export function releaseLocation(pin) {
  if (!pin || typeof pin.version !== 'string' || !version.test(pin.version) ||
      pin.url !== base + pin.version + '/manifest.json' ||
      !Number.isSafeInteger(pin.bytes) || pin.bytes < 1 || pin.bytes > 4096 ||
      !validModel(pin.modelBytes) || typeof pin.modelSha256 !== 'string' || !digest.test(pin.modelSha256) ||
      typeof pin.sha256 !== 'string' || !digest.test(pin.sha256)) throw Error('unavailable');
  return base + pin.version + '/';
}

export function readManifest(bytes, pin, createHash) {
  const location = releaseLocation(pin);
  if (!(bytes instanceof Uint8Array) || bytes.length !== pin.bytes ||
      hex(createHash().update(bytes).digest()) !== pin.sha256) throw Error('manifest');
  let data;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw Error('manifest'); }
  const expected = {
    schema:1, id:'promises-prayer', name:'Promises Prayer', version:pin.version,
    architecture:'qwen3-0.6b-gguf-q4_k_m', url:location + pin.modelSha256 + '.gguf',
    sha256:pin.modelSha256, bytes:pin.modelBytes
  };
  if (!data || Object.keys(data).length !== Object.keys(expected).length ||
      Object.entries(expected).some(([key,value]) => data[key] !== value)) throw Error('manifest');
  return expected;
}

// Always verify from disk. Stream the saved prefix as well as new bytes, so
// a partial file, interrupted transfer or size-preserving edit is never trusted.
export async function verifyModel(file, pin, createHash, signal, progress=()=>{}) {
  check(signal);
  if (!file.exists || file.size !== pin.modelBytes) throw Error('integrity');
  // The signed Android build exposes a streaming file digest on the native
  // I/O dispatcher. Do not run the initial voice download's hash on the UI
  // event loop while the member is entering a code or starting a session.
  if(typeof file.digest==='function'){
    const digest=await file.digest('SHA-256');
    check(signal);
    if(!file.exists||file.size!==pin.modelBytes||digest!==pin.modelSha256)throw Error('integrity');
    progress('checking',pin.modelBytes,pin.modelBytes);
    return;
  }
  const hash = createHash(), handle = file.open('r');
  try {
    let read = 0;
    while (read < pin.modelBytes) {
      check(signal);
      const bytes = await handle.readBytes(Math.min(hashSize,pin.modelBytes-read));
      check(signal);
      if (!bytes.length || bytes.length > hashSize || bytes.length > pin.modelBytes-read) throw Error('integrity');
      hash.update(bytes);
      read += bytes.length;
      progress('checking', read, pin.modelBytes);
    }
    check(signal);
    if (file.size !== pin.modelBytes || hex(hash.digest()) !== pin.modelSha256) throw Error('integrity');
  } finally {
    handle.close();
  }
}

export const connectionAllowed = (state, wifiOnly) => state?.isConnected === true &&
  state.isInternetReachable !== false && (!wifiOnly || state.type === 'WIFI');

// Only request fixed-size ranges from the pinned, immutable file. Reject an
// origin returning the whole file on resume. No bearer, cookies or redirects.
async function receive({url, range, expectedBytes, request, signal, write}) {
  check(signal);
  const work = new AbortController(), cancel = () => work.abort();
  const timeout = setTimeout(cancel, 90_000);
  signal.addEventListener('abort',cancel);
  let reader;
  try {
    const headers = {'Accept-Encoding':'identity'};
    if (range) headers.Range = 'bytes=' + range.start + '-' + range.end;
    const response = await request(url,{
      method:'GET', signal:work.signal, credentials:'omit', cache:'no-store', redirect:'error', headers
    });
    check(signal);
    if (response.redirected || response.url !== url || response.status !== (range ? 206 : 200) ||
        response.headers.get('content-length') !== String(expectedBytes) ||
        ![null,'identity'].includes(response.headers.get('content-encoding')) ||
        (range && response.headers.get('content-range') !== 'bytes '+range.start+'-'+range.end+'/'+range.total)) {
      throw Error('source');
    }
    reader = response.body.getReader();
    let count = 0;
    while (true) {
      check(signal);
      const {done,value} = await reader.read();
      check(signal);
      if (work.signal.aborted) throw Error('network');
      if (done) break;
      if (!(value instanceof Uint8Array) || value.byteLength + count > expectedBytes) throw Error('source');
      await write(value,count);
      count += value.byteLength;
    }
    if (count !== expectedBytes) throw Error('network');
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort',cancel);
    cancel();
    reader?.releaseLock();
  }
}

// The only app caller passes the build pin. Keep the transport injectable for
// deterministic interrupted transfers in the native test suite.
export async function installPack(pin, {request,createHash,files,available,network},
    {signal,wifiOnly=true,progress=()=>{}}) {
  releaseLocation(pin);
  check(signal);
  const {partial,installed}=files(pin);
  if (installed.exists) {
    await verifyModel(installed,pin,createHash,signal,progress);
    return installed.uri;
  }
  let offset=partial.exists ? partial.size : 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > pin.modelBytes) throw Error('integrity');
  if (available() < pin.modelBytes-offset+reserve) throw Error('space');
  async function ensureNetwork() {
    check(signal);
    if (!connectionAllowed(await network(),wifiOnly)) throw Error(wifiOnly?'wifi':'network');
    check(signal);
  }
  await ensureNetwork();
  const manifest=new Uint8Array(pin.bytes);
  await receive({url:pin.url,request,signal,expectedBytes:manifest.length,
    write:(bytes,start)=>manifest.set(bytes,start)});
  const pack=readManifest(manifest,pin,createHash);
  check(signal);
  if (!partial.exists) partial.create({overwrite:false});
  const handle=partial.open('wa');
  try {
    while (offset < pack.bytes) {
      await ensureNetwork();
      const end=Math.min(offset+rangeSize,pack.bytes)-1;
      await receive({
        url:pack.url, request, signal, expectedBytes:end-offset+1, range:{start:offset,end,total:pack.bytes},
        write:async bytes=>{
          await handle.writeBytes(bytes);
          offset+=bytes.byteLength;
          progress('downloading',offset,pack.bytes);
        }
      });
    }
  } finally { handle.close(); }
  try {
    await verifyModel(partial,pin,createHash,signal,progress);
  } catch(error) {
    if (error.message==='integrity' && partial.exists) partial.delete();
    throw error;
  }
  check(signal);
  await partial.move(installed,{overwrite:false});
  return installed.uri;
}
