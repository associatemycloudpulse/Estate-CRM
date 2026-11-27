// Run after a build (npm run build:deploy): writes a .br and a .gz copy beside every text file in dist, compressed once
// instead of on every request. A web server set to serve pre-compressed files (nginx: gzip_static / brotli_static) sends
// these. It is a separate step so an everyday build stays quick.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);
const dist = fileURLToPath(new URL('../dist', import.meta.url));

const files = (await readdir(dist, { recursive: true })).filter((name) => /\.(js|css|html|svg|json|webmanifest)$/.test(name));
let written = 0;
await Promise.all(
  files.map(async (name) => {
    const path = join(dist, name);
    const source = await readFile(path);
    if (source.length < 1024) return; // too small to gain anything
    const [zipped, squeezed] = await Promise.all([gz(source, { level: 9 }), brotli(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })]);
    await Promise.all([writeFile(`${path}.gz`, zipped), writeFile(`${path}.br`, squeezed)]);
    written += 1;
  }),
);
console.log(`Compressed ${written} files (.br and .gz).`);
