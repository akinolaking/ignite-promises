import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'

// Only the changed bytes of the signed release live in Git. Reconstruct once
// during deployment. No signing material or installation-time patch is used.
const release = new URL('../releases/android/', import.meta.url)
const original = 'https://expo.dev/artifacts/eas/fvIqQ1bN_V8MmawW8ow6tOrqmvmSVRoEGc_bpo4MmlM.apk'
const hash = data => createHash('sha256').update(data).digest('hex')

async function fetchBase(expected) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(original, {signal: AbortSignal.timeout(90000)})
      if (!response.ok) throw Error('Android archive request failed with ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (hash(bytes) !== expected) throw Error('Unexpected Android archive')
      return bytes
    } catch (error) {
      if (attempt === 2) throw error
      await wait(1500 * (attempt + 1))
    }
  }
}

export async function publishAndroid(out, localBase) {
  const {parts, size, sha256, baseSha256, ranges} = JSON.parse(await readFile(new URL('18.json', release)))
  const base = localBase ? await readFile(localBase) : await fetchBase(baseSha256)
  if (hash(base) !== baseSha256) throw Error('Android base failed integrity check')
  const deltas = await Promise.all(Array.from({length: parts}, async (_, i) => Buffer.from(await readFile(new URL('18-'+i+'.b64', release),'ascii'),'base64')))
  const sources = [base, inflateSync(Buffer.concat(deltas), {maxOutputLength: 12 * 1024 * 1024})]
  const bytes = Buffer.concat(ranges.map(([source,start,length]) => sources[source].subarray(start,start+length)))
  if (bytes.length !== size || hash(bytes) !== sha256) throw Error('Android download failed integrity check')
  const dir = join(out, 'downloads')
  const file = 'Promises-1.0.0-18.apk'
  await mkdir(dir,{recursive:true})
  await writeFile(join(dir,file),bytes)
  await writeFile(join(dir,file+'.sha256'),sha256+'  '+file+'\n')
  console.log('Verified Android download', file, size, sha256)
}
