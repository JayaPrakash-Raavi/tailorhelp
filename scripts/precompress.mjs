// Packs the page's own files once, when the image is built (see Dockerfile): app.js.br and app.js.gz are
// written beside app.js, at the best settings, and the server sends them as they are while they are newer
// than the file (server/index.js, packedFile). So a cold start does no packing at all: on a small share of a
// CPU, the first visitors' pages are not slowed by it.
// Usage: node scripts/precompress.mjs [folder]   (public/ by default)
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { brotliCompress, gzip, constants as ZLIB } from 'node:zlib';
import { promisify } from 'node:util';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || path.join(import.meta.dirname, '..', 'public'));
// Pages are made afresh for each visit (they name the current fingerprints): only the files they bring in are packed
const PACKS = new Set(['.js', '.css', '.svg', '.json', '.webmanifest', '.txt']);
const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

let raw = 0, br = 0, files = 0;
const t0 = performance.now();
for (const name of await readdir(dir)) {
  const file = path.join(dir, name);
  if (!PACKS.has(path.extname(name)) || !(await stat(file)).isFile()) continue;
  const buf = await readFile(file);
  const [b, g] = await Promise.all([
    brotli(buf, { params: { [ZLIB.BROTLI_PARAM_QUALITY]: 11, [ZLIB.BROTLI_PARAM_SIZE_HINT]: buf.length } }),
    gz(buf, { level: 9 }),
  ]);
  // Only when packing makes it smaller; otherwise the file is sent as it is
  if (b.length < buf.length) await writeFile(`${file}.br`, b);
  if (g.length < buf.length) await writeFile(`${file}.gz`, g);
  raw += buf.length; br += Math.min(b.length, buf.length); files++;
}
console.log(`precompress: ${files} files, ${Math.round(raw / 1024)} KB -> ${Math.round(br / 1024)} KB (br) in ${Math.round(performance.now() - t0)} ms`);
