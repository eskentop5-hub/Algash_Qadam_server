// npm run catalog: проверяет data/opportunities/*.yml и пишет public/catalog.json.
// Если есть ошибки, сборка останавливается (код 1) и печатает понятные сообщения.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildCatalog } from '../shared/catalog';

const root = resolve(import.meta.dirname, '..');
const dir = process.env.CATALOG_DIR ? resolve(process.env.CATALOG_DIR) : resolve(root, 'data/opportunities');
const res = buildCatalog({
  dir,
  placeFile: resolve(root, 'config/place.json'),
  allowDemo: process.env.ALLOW_DEMO === '1',
  candidatesDir: process.env.CATALOG_DIR ? undefined : resolve(root, 'data/candidates'),
  photosDir: resolve(root, 'public/photos'),
  registryFile: resolve(root, 'data/sources/registry.yml'),
  syncStateFile: resolve(root, 'data/sync/state.json'),
});

// Демо для жюри (DEMO_MODE=1): добавляем тестовые записи из data/demo с пометкой [ТЕСТ].
// Правила кейса: демо идёт на тестовых данных, а в заявке это прямо раскрыто.
if (process.env.DEMO_MODE === '1') {
  const demo = buildCatalog({ dir: resolve(root, 'data/demo'), placeFile: resolve(root, 'config/place.json'), allowDemo: true });
  res.errors.push(...demo.errors.map((e) => `demo: ${e}`));
  res.catalog.items.push(...demo.catalog.items);
  res.catalog.demo = true;
  res.catalog.version += '-demo';
  console.log(`DEMO_MODE: добавлено тестовых записей [ТЕСТ]: ${demo.catalog.items.length}`);
}

for (const w of res.warnings) console.warn('⚠', w);
if (res.errors.length) {
  console.error('\nОшибки каталога:');
  for (const e of res.errors) console.error('✗', e);
  process.exit(1);
}
mkdirSync(resolve(root, 'public'), { recursive: true });
writeFileSync(resolve(root, 'public/catalog.json'), JSON.stringify(res.catalog));
const pending = res.catalog.items.filter((i) => i.evidence.review === 'pending').length;
console.log(`Каталог: ${res.catalog.items.length} записей из ${res.files} файлов (проверено командой: ${res.catalog.items.length - pending}, ждут проверки: ${pending}), версия ${res.catalog.version}`);
if (pending) console.log('Кандидаты из data/candidates показываются с пометкой «ждёт проверки», заявку на них подать нельзя. Проверка: npm run review');
if (res.catalog.items.length === 0) console.log('Каталог пуст: интерфейс покажет пустое состояние. Добавьте реальные записи в data/opportunities/.');
