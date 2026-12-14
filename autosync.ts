// Автопроверка источников на работающем сервере (AUTO_SYNC=1): раз в сутки запускает ту же проверку, что npm run sync,
// и пересобирает каталог с пометками «источник изменился / недоступен» прямо в dist/catalog.json. Ничего не подтверждает сама.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildCatalog } from '../shared/catalog';
import { readSources, readSyncState } from '../shared/sources';
import { runSync } from '../scripts/sync-lib';

export function startAutoSync(root: string, catalogFile: string, everyH = 24) {
  const run = async () => {
    try {
      const stateFile = resolve(root, 'data/sync/state.json');
      const state = readSyncState(stateFile);
      const res = await runSync({ sources: readSources(resolve(root, 'data/sources/registry.yml')), state, inboxDir: resolve(root, 'data/inbox'), logFile: resolve(root, 'data/sync/log.jsonl') });
      mkdirSync(dirname(stateFile), { recursive: true });
      writeFileSync(stateFile, JSON.stringify(state, null, 2));
      const b = buildCatalog({ dir: resolve(root, 'data/opportunities'), candidatesDir: resolve(root, 'data/candidates'), photosDir: resolve(root, 'public/photos'),
        registryFile: resolve(root, 'data/sources/registry.yml'), syncStateFile: stateFile, placeFile: resolve(root, 'config/place.json') });
      if (!b.errors.length && existsSync(dirname(catalogFile))) {
        writeFileSync(catalogFile, JSON.stringify(b.catalog));
        for (const ext of ['.br', '.gz']) rmSync(catalogFile + ext, { force: true }); // старые сжатые копии больше не верны
      }
      console.log(`[autosync] ${new Date().toISOString()}: ${res.map((r) => `${r.id}=${r.status}`).join(', ')}`);
    } catch (e) { console.error('[autosync] ошибка:', (e as Error).message); }
  };
  setTimeout(run, 30_000).unref();
  setInterval(run, everyH * 3_600_000).unref();
}
