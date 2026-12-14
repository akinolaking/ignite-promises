import { publishContracts } from './contracts.mjs';
import { copyFile, mkdir, readdir, realpath, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assets } from '../web/assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'public');
if (new Set(assets).size !== assets.length) throw Error('Duplicate output path');
for (const file of assets) {
  if (!/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:mjs|html|css|js|svg|json|png)$/i.test(file) ||
      /^(?:api|server|db|training|mobile|validation|scripts)\//.test(file) ||
      (file.endsWith('.json') && file !== 'manifest.json') ||
      await realpath(join(root, file)) !== resolve(root, file)) {
    throw Error('Invalid public asset: ' + file);
  }
}
// Own only this generated directory. Never follow symlinks to output paths.
if (out !== resolve(root) + sep + 'public') throw Error('Unexpected build path');
await rm(out, { recursive: true, force: true });
for (const file of assets) {
  const dest = join(out, file);
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(join(root, file), dest);
}
const output = await readdir(out, { recursive: true, withFileTypes: true });
if (output.filter(entry => entry.isFile()).length !== assets.length) throw Error('Unexpected output');
console.log('Built ' + assets.length + ' browser assets');
await publishContracts(root,out);
