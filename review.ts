// Очередь проверки для команды. Ничего не публикует само: только по команде участника.
//   npm run review                                  — что ждёт проверки
//   npm run review -- approve <id> --by T1 [--level public_source|confirmed --confirmed-by T2 --confirmed-on 2026-12-13]
//        переносит кандидата из data/candidates в data/opportunities и ставит дату и автора проверки
//   npm run review -- reject <id>                   — убрать кандидата (файл уходит в data/candidates/rejected/)
//   npm run review -- recheck <id> --by T1          — команда перепроверила запись: новая дата, сброс пометки «источник изменился»
//   npm run review -- inbox-clear <source_id>       — отметить новые пункты ленты как просмотренные
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseDocument } from 'yaml';
import { readSources, readSyncState, sourceForUrl } from '../shared/sources';
import { opportunitySchema } from '../shared/schema';

const root = resolve(import.meta.dirname, '..');
const candDir = resolve(root, 'data/candidates');
const oppDir = resolve(root, 'data/opportunities');
const inboxDir = resolve(root, 'data/inbox');
const stateFile = resolve(root, 'data/sync/state.json');
const [cmd, id] = process.argv.slice(2);
const arg = (k: string) => { const a = process.argv.indexOf(k); return a > 0 ? process.argv[a + 1] : undefined; };
const today = new Date().toISOString().slice(0, 10);
const ymls = (d: string) => (existsSync(d) ? readdirSync(d).filter((f) => /\.ya?ml$/.test(f) && !f.startsWith('_')) : []);
const findFile = (d: string, want: string) => ymls(d).find((f) => {
  const doc = parseDocument(readFileSync(join(d, f), 'utf-8')).toJS() as { id?: string };
  return doc?.id === want;
});
const die = (m: string) => { console.error(`✗ ${m}`); process.exit(1); };
const needBy = () => { const by = arg('--by'); if (!by || !/^T\d{1,2}$/.test(by)) die('укажите, кто проверил: --by T1'); return by!; };

if (!cmd) {
  const cands = ymls(candDir);
  console.log(`Кандидаты (ждут проверки): ${cands.length}`);
  for (const f of cands) {
    const d = parseDocument(readFileSync(join(candDir, f), 'utf-8')).toJS();
    console.log(`  • ${d.id} — ${d.title?.ru} (${d.org?.name})\n    источник: ${d.evidence?.source_url} [${d.evidence?.source_kind ?? '?'}], найдено ${d.evidence?.verified_at}`);
  }
  const inbox = existsSync(inboxDir) ? readdirSync(inboxDir).filter((f) => f.endsWith('.json')) : [];
  let n = 0;
  for (const f of inbox) {
    const items = JSON.parse(readFileSync(join(inboxDir, f), 'utf-8')) as { title: string; url: string; status: string }[];
    const pend = items.filter((i) => i.status === 'pending_review');
    n += pend.length;
    if (pend.length) { console.log(`\nНовое в ленте ${f.replace('.json', '')}: ${pend.length}`); pend.slice(0, 10).forEach((i) => console.log(`  • ${i.title}\n    ${i.url}`)); }
  }
  if (!n) console.log('\nНовых пунктов из лент нет.');
  const state = readSyncState(stateFile);
  const changed = Object.entries(state.sources).filter(([, s]) => s.unavailable || (s.hash && s.baseline_hash && s.hash !== s.baseline_hash));
  if (changed.length) { console.log('\nИсточники, которые надо перепроверить:'); changed.forEach(([k, s]) => console.log(`  • ${k}: ${s.unavailable ? 'недоступен' : 'страница изменилась'}`)); }
  console.log('\nКоманды: approve <id> --by T1 | reject <id> | recheck <id> --by T1');
  process.exit(0);
}

if (cmd === 'approve') {
  if (!id) die('укажите id');
  const by = needBy();
  const f = findFile(candDir, id) ?? die(`кандидат ${id} не найден в data/candidates`)!;
  const doc = parseDocument(readFileSync(join(candDir, f as string), 'utf-8'));
  const level = arg('--level') ?? 'public_source';
  if (!['public_source', 'confirmed'].includes(level)) die('--level: public_source или confirmed');
  doc.setIn(['evidence', 'level'], level);
  doc.deleteIn(['evidence', 'review']);
  doc.setIn(['evidence', 'verified_by'], by);
  doc.setIn(['evidence', 'verified_at'], today);
  if (level === 'confirmed') {
    const cb = arg('--confirmed-by'); const co = arg('--confirmed-on');
    if (!cb || !co) die('для confirmed нужны --confirmed-by T2 --confirmed-on YYYY-MM-DD (кто говорил с организацией и когда)');
    doc.setIn(['evidence', 'confirmed_by'], cb); doc.setIn(['evidence', 'confirmed_on'], co);
  }
  const check = opportunitySchema.safeParse(doc.toJS());
  if (!check.success) die(`после правки запись не проходит проверку:\n${check.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  writeFileSync(join(oppDir, f as string), String(doc));
  renameSync(join(candDir, f as string), join(candDir, `_approved-${f}`));
  console.log(`✓ ${id} опубликован как ${level}, проверил ${by} ${today}. Файл: data/opportunities/${f}. Дальше: npm run build`);
} else if (cmd === 'reject') {
  if (!id) die('укажите id');
  const f = findFile(candDir, id) ?? die(`кандидат ${id} не найден`)!;
  mkdirSync(join(candDir, 'rejected'), { recursive: true });
  renameSync(join(candDir, f as string), join(candDir, 'rejected', f as string));
  console.log(`✓ ${id} убран из кандидатов (data/candidates/rejected/${f})`);
} else if (cmd === 'recheck') {
  if (!id) die('укажите id');
  const by = needBy();
  const f = findFile(oppDir, id) ?? die(`запись ${id} не найдена в data/opportunities`)!;
  const doc = parseDocument(readFileSync(join(oppDir, f as string), 'utf-8'));
  doc.setIn(['evidence', 'verified_at'], today);
  doc.setIn(['evidence', 'verified_by'], by);
  writeFileSync(join(oppDir, f as string), String(doc));
  const url = doc.getIn(['evidence', 'source_url']) as string | undefined;
  const src = url ? sourceForUrl(readSources(resolve(root, 'data/sources/registry.yml')), url) : undefined;
  if (src) {
    const state = readSyncState(stateFile);
    const s = state.sources[src.id];
    if (s?.hash) { s.baseline_hash = s.hash; writeFileSync(stateFile, JSON.stringify(state, null, 2)); }
  }
  console.log(`✓ ${id} перепроверен ${by} ${today}${src ? `, точка отсчёта источника ${src.id} обновлена` : ''}. Дальше: npm run build`);
} else if (cmd === 'inbox-clear') {
  if (!id) die('укажите id источника');
  const f = join(inboxDir, `${id}.json`);
  if (!existsSync(f)) die('нет такого файла во входящих');
  const items = JSON.parse(readFileSync(f, 'utf-8')) as { status: string }[];
  writeFileSync(f, JSON.stringify(items.map((i) => ({ ...i, status: 'reviewed' })), null, 2));
  console.log(`✓ входящие ${id} отмечены как просмотренные`);
} else die(`неизвестная команда ${cmd}`);
