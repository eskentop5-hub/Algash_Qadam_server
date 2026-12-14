// npm run size: бюджет первой загрузки для каждой страницы (главная и /app). Превышение: код выхода 1.
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dist = resolve(import.meta.dirname, '../dist');
const gz = (p: string) => gzipSync(readFileSync(join(dist, p))).length;
const kb = (n: number) => `${(n / 1024).toFixed(1)} КБ`;
const BUDGET = { js: 100 * 1024, css: 20 * 1024, total: 250 * 1024 };
const catalog = gz('catalog.json');
let bad = false;

for (const [name, file] of [['Главная /', 'index.html'], ['Приложение /app', 'app/index.html']] as const) {
  const html = readFileSync(join(dist, file), 'utf-8');
  const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  const js = refs.filter((r) => r.endsWith('.js')).reduce((s, r) => s + gz(r), 0);
  const css = refs.filter((r) => r.endsWith('.css')).reduce((s, r) => s + gz(r), 0);
  const total = js + css + gz(file) + catalog;
  console.log(`${name}: JS ${kb(js)} / ${kb(BUDGET.js)}, CSS ${kb(css)} / ${kb(BUDGET.css)}, всего с HTML и каталогом ${kb(total)} / ${kb(BUDGET.total)}`);
  if (js > BUDGET.js || css > BUDGET.css || total > BUDGET.total) { console.error(`Бюджет превышен: ${name}`); bad = true; }
}
console.log('Шрифт Inter (не входит в бюджет, грузится только при хорошем соединении): кириллица ~19 КБ + расширенная ~26 КБ + латиница ~48 КБ, по частям.');
if (bad) process.exit(1);
console.log('Бюджет соблюдён');
