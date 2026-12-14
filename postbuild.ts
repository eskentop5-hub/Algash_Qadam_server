// Запускается после vite build:
//  1) подставляет в dist/sw.js список файлов для офлайна и версию;
//  2) заранее сжимает файлы (brotli и gzip), чтобы сервер не тратил процессор на каждый запрос.
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';

const dist = resolve(import.meta.dirname, '../dist');
const assets = readdirSync(join(dist, 'assets')).filter((f) => !f.endsWith('.br') && !f.endsWith('.gz'));
const shell = ['/index.html', '/app/index.html', '/manifest.webmanifest', '/icon.svg', '/catalog.json', '/stats.json', '/places-index.json', ...assets.map((f) => `/assets/${f}`)];
// Организаторский экран нужен не всем: не заставляем каждого школьника скачивать его заранее.
const precache = shell.filter((p) => !/Organizer/i.test(p));

const version = createHash('sha1').update(assets.join(',') + readFileSync(join(dist, 'catalog.json')) + readFileSync(join(dist, 'places-index.json'))).digest('hex').slice(0, 10);
const swPath = join(dist, 'sw.js');
writeFileSync(swPath, readFileSync(swPath, 'utf-8').replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache)));

let n = 0;
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!['.js', '.css', '.html', '.json', '.svg', '.webmanifest'].includes(extname(f))) continue;
    const buf = readFileSync(p);
    if (buf.length < 300) continue;
    writeFileSync(p + '.br', brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
    writeFileSync(p + '.gz', gzipSync(buf, { level: 9 }));
    n++;
  }
};
walk(dist);
console.log(`postbuild: версия офлайн-кэша ${version}, файлов в предзагрузке ${precache.length}, сжато ${n}`);
