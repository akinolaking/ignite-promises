// Offline packaging only. The model's expected digest must come from the
// independently reviewed quantised artifact. Never derive it from a URL.
import { readReview } from './acceptance.mjs';
import { createHash } from 'node:crypto';
import { open, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const validVersion = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;
const digest = /^[a-f0-9]{64}$/;
const host = 'https://models.mypromises.xyz/promises-prayer/';
const requireThat = (condition,message='Invalid model metadata') => {
  if (!condition) throw new Error(message);
};

// GGUF v3, little-endian. Bound the metadata read and all arrays before
// passing even a reviewed digest to the app. This verifies the declared
// architecture, not tensor correctness, quality, approval or ownership.
export function checkHeader(data) {
  let offset = 0;
  function take(bytes) {
    requireThat(Number.isSafeInteger(bytes) && bytes >= 0 && offset + bytes <= data.length);
    const start = offset;
    offset += bytes;
    return start;
  }
  const u32 = () => data.readUInt32LE(take(4));
  const u64 = () => Number(data.readBigUInt64LE(take(8)));
  const string = () => {
    const size = u64();
    const pos = take(size);
    return data.toString('utf8',pos,pos+size);
  };
  requireThat(data.toString('latin1',0,4) === 'GGUF');
  offset=4;
  requireThat(u32() === 3);
  const tensors = u64(), count = u64();
  requireThat(tensors >= 28 && tensors <= 4096 && count <= 2048);
  const widths = [1,1,2,2,4,4,4,1,0,0,8,8,8];
  function skip(type,n) {
    requireThat(n <= 1000000);
    if (type === 8) {
      for (let i=0;i<n;i++) take(u64());
    } else {
      requireThat(widths[type] > 0);
      take(n*widths[type]);
    }
  }
  const metadata = new Map();
  for (let i=0;i<count;i++) {
    const key = string(), type = u32();
    requireThat(key.length > 0 && key.length <= 65535 && !metadata.has(key));
    let value;
    if (type===8) value = string();
    else if (type===4) value = u32();
    else if (type===10) value = u64();
    else if (type===9) skip(u32(),u64());
    else skip(type,1);
    metadata.set(key,value);
  }
  // llama.cpp LLAMA_FTYPE_MOSTLY_Q4_K_M = 15.
  const fields = {
    'general.architecture':'qwen3', 'general.file_type':15,
    'qwen3.block_count':28, 'qwen3.embedding_length':1024, 'qwen3.feed_forward_length':3072,
    'qwen3.attention.head_count':16, 'qwen3.attention.head_count_kv':8
  };
  for (const [key,value] of Object.entries(fields)) requireThat(metadata.get(key) === value);
}

export function manifestFor(version, bytes, sha256, expected) {
  requireThat(typeof version === 'string' && validVersion.test(version),'Invalid model version');
  requireThat(Number.isSafeInteger(bytes) && bytes >= 200000000 && bytes <= 600000000,'Unexpected model size');
  requireThat(typeof sha256 === 'string' && digest.test(sha256) && expected === sha256,'Unapproved model digest');
  const base = host + version + '/';
  const manifest = Buffer.from(JSON.stringify({
    schema:1, id:'promises-prayer', name:'Promises Prayer', version, architecture:'qwen3-0.6b-gguf-q4_k_m',
    url:base+sha256+'.gguf', sha256, bytes
  })+'\n');
  const pin = {
    version, url:base+'manifest.json', bytes:manifest.length,
    sha256:createHash('sha256').update(manifest).digest('hex'),
    modelBytes:bytes, modelSha256:sha256
  };
  return {manifest,pin};
}

export async function stage(file, version, expected, output, evidence, reviewDigest) {
  requireThat(typeof output === 'string' && output.length > 0 && digest.test(expected),'Specify an approved model digest and output');
  const handle = await open(file,'r');
  try {
    const stat = await handle.stat();
    requireThat(stat.isFile() && stat.size >= 200000000 && stat.size <= 600000000,'Unexpected model size');
    const review=await readReview(evidence,reviewDigest,expected);
    requireThat(review.eligible,'Prayer release review did not meet acceptance criteria');
    const header = Buffer.alloc(32*1024*1024);
    let filled=0;
    const hash = createHash('sha256');
    let bytes=0;
    for await (const chunk of handle.createReadStream({autoClose:false, end:stat.size-1})) {
      if (filled < header.length) filled += chunk.copy(header,filled);
      bytes += chunk.length;
      hash.update(chunk);
    }
    requireThat(bytes === stat.size && (await handle.stat()).size === bytes,'Model size changed while reading');
    const {manifest,pin} = manifestFor(version,bytes,hash.digest('hex'),expected);
    checkHeader(header.subarray(0,filled));
    await writeFile(output,manifest,{flag:'wx',mode:0o600});
    return pin;
  } finally {
    await handle.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 8) throw Error('Expected model.gguf version approved-sha256 manifest.json review.json review-sha256');
  console.log(JSON.stringify(await stage(...process.argv.slice(2))));
}
