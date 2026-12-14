// npm run sync            — проверить источники, у которых подошёл срок (period_hours)
// npm run sync -- --force — проверить все автоматические источники сейчас
// npm run sync -- --only <id>
// Результат: data/sync/state.json (журнал состояния), data/sync/log.jsonl (журнал попыток),
// data/inbox/<source>.json (новые пункты лент: ждут проверки командой). После sync запустите npm run build,
// чтобы пометки «источник изменился / недоступен» попали в каталог.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readSources, readSyncState } from '../shared/sources';
import { runSync } from './sync-lib';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const stateFile = resolve(root, 'data/sync/state.json');
const sources = readSources(resolve(root, 'data/sources/registry.yml'));
const state = readSyncState(stateFile);

const auto = sources.filter((s) => s.enabled && s.method !== 'manual');
console.log(`Источников в реестре: ${sources.length}, с автоматической проверкой: ${auto.length}`);
if (!auto.length) console.log('Автоматических источников нет: все проверяются вручную (npm run review).');

const res = await runSync({
  sources, state,
  inboxDir: resolve(root, 'data/inbox'),
  logFile: resolve(root, 'data/sync/log.jsonl'),
  force: args.includes('--force'),
  only: args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined,
});
mkdirSync(resolve(root, 'data/sync'), { recursive: true });
writeFileSync(stateFile, JSON.stringify(state, null, 2));

const label: Record<string, string> = {
  ok: 'проверен', not_modified: 'не изменился (304)', not_due: 'рано, ещё не подошёл срок', manual: 'ручная проверка',
  robots_disallow: 'robots.txt запрещает: не трогаем', timeout: 'таймаут', https_required: 'нужен https',
};
for (const r of res) {
  const extra = r.changed ? (r.newItems ? `, новых пунктов: ${r.newItems}` : ', страница изменилась: перепроверьте записи') : '';
  console.log(`• ${r.id}: ${label[r.status] ?? r.status}${extra}`);
}
const failed = res.filter((r) => !r.skipped && !['ok', 'not_modified'].includes(r.status));
if (failed.length) console.log(`\nНе удалось: ${failed.length}. После 3 неудач подряд записи этого источника получат пометку «источник недоступен».`);
console.log('\nДальше: npm run review (что ждёт проверки), затем npm run build.');
