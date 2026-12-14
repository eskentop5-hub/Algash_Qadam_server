// npm run check:dist: боевая сборка не должна содержать тестовые карточки, секреты и токены организаций.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const secrets: string[] = [];
const orgsFile = process.env.ORGS_FILE ?? join(root, 'data/private/orgs.json');
if (existsSync(orgsFile)) {
  try { for (const o of Object.values(JSON.parse(readFileSync(orgsFile, 'utf-8')).orgs ?? {}) as { token: string }[]) if (o.token) secrets.push(o.token); } catch { /* */ }
}
if (process.env.ADMIN_KEY) secrets.push(process.env.ADMIN_KEY);
if (process.env.TELEGRAM_BOT_TOKEN) secrets.push(process.env.TELEGRAM_BOT_TOKEN);

// Слово is_demo есть в коде главной (фильтр), поэтому в данных его ищем только в .json и .html
const FORBIDDEN = ['[ТЕСТ]', 'tests/fixtures', 'data/private', 'x-admin-key', 'TELEGRAM_BOT_TOKEN'];
const bad: string[] = [];
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!['.js', '.css', '.html', '.json', '.svg', '.webmanifest', '.txt'].includes(extname(f))) continue;
    const t = readFileSync(p, 'utf-8');
    if (['.json', '.html'].includes(extname(f)) && t.includes('is_demo')) bad.push(`${p.slice(dist.length + 1)}: содержит «is_demo»`);
    for (const w of FORBIDDEN) if (t.includes(w)) bad.push(`${p.slice(dist.length + 1)}: содержит «${w}»`);
    for (const sct of secrets) if (t.includes(sct)) bad.push(`${p.slice(dist.length + 1)}: содержит секрет из окружения или orgs.json`);
  }
};
const cat = JSON.parse(readFileSync(join(dist, 'catalog.json'), 'utf-8'));
// Демо-сборка для жюри: тестовые записи [ТЕСТ] разрешены только в catalog.json и только с флагом demo.
const demo = process.env.DEMO_MODE === '1' && cat.demo === true;
walk(dist);
if (demo) {
  const isCat = (b: string) => /^catalog\.json(\.gz|\.br)?: содержит «(\[ТЕСТ\]|is_demo)»$/.test(b);
  for (let i = bad.length - 1; i >= 0; i--) if (isCat(bad[i])) bad.splice(i, 1);
  for (const o of cat.items ?? []) if (o.is_demo && !String(o.title?.ru ?? '').includes('[ТЕСТ]')) bad.push(`catalog.json: демо-запись ${o.id} без пометки [ТЕСТ]`);
} else {
  for (const o of cat.items ?? []) if (o.is_demo || /\[ТЕСТ\]/.test(JSON.stringify(o))) bad.push(`catalog.json: тестовая запись ${o.id}`);
}
if (bad.length) { console.error('Боевая сборка содержит лишнее:\n' + bad.join('\n')); process.exit(1); }
if (demo) console.log(`check:dist: ДЕМО-сборка, тестовых записей [ТЕСТ]: ${cat.items.filter((o: { is_demo?: boolean }) => o.is_demo).length} (только в catalog.json)`);
console.log(`check:dist: ${demo ? 'кроме демо-записей, ' : ''}тестовых данных и секретов в dist нет (проверено секретов: ${secrets.length}, записей каталога: ${cat.items.length})`);
