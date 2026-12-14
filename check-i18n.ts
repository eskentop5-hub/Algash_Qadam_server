// npm run check:i18n: в обоих языках одинаковый набор ключей, и все ключи из кода существуют.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const ru = JSON.parse(readFileSync(join(root, 'src/i18n/ru.json'), 'utf-8')) as Record<string, string>;
const kk = JSON.parse(readFileSync(join(root, 'src/i18n/kk.json'), 'utf-8')) as Record<string, string>;
let bad = 0;
for (const k of Object.keys(ru)) if (!(k in kk)) { console.error(`✗ нет казахского перевода: ${k}`); bad++; }
for (const k of Object.keys(kk)) if (!(k in ru)) { console.error(`✗ нет русского текста: ${k}`); bad++; }
for (const k of Object.keys(kk)) if (!kk[k].trim()) { console.error(`✗ пустой казахский текст: ${k}`); bad++; }

// статические вызовы T('ключ') и t(lang, 'ключ')
const used = new Set<string>();
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) {
  const s = readFileSync(p, 'utf-8');
  for (const m of s.matchAll(/\bT\('([a-z_]+(?:\.[a-z_]+)+)'/g)) used.add(m[1]);
} } };
walk(join(root, 'src'));
for (const k of used) if (!(k in ru)) { console.error(`✗ ключ из кода не найден в переводах: ${k}`); bad++; }

console.log(`Ключей: ${Object.keys(ru).length}, используется статически: ${used.size}`);
console.log('ВНИМАНИЕ: казахские тексты написаны ИИ и ждут проверки носителем языка (все ключи в src/i18n/kk.json).');
if (bad) process.exit(1);
console.log('i18n: ок');
