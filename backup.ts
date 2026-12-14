// Резервные копии базы: VACUUM INTO даёт целостный снимок без остановки сервера.
// Включается переменной BACKUP_DIR (на хостинге это каталог на постоянном диске). Хранится последние `keep` копий.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DB } from './db';

const NAME_RE = /^app-\d{4}-\d{2}-\d{2}-\d{4}\.db$/;

export function backupNow(db: DB, dir: string, now: Date = new Date(), keep = 14): string {
  mkdirSync(dir, { recursive: true });
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}`;
  const file = resolve(dir, `app-${stamp}.db`);
  rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = readdirSync(dir).filter((f) => NAME_RE.test(f)).sort().slice(0, -Math.max(1, keep));
  for (const f of old) rmSync(resolve(dir, f), { force: true });
  return file;
}

/** Копия сразу при запуске и далее раз в `everyHours`. Ошибка копирования пишется в лог и не роняет сервер. */
export function startBackups(db: DB, dir: string, everyHours = 24, keep = 14): () => void {
  const run = () => {
    try { console.log('Резервная копия базы:', backupNow(db, dir, new Date(), keep)); }
    catch (e) { console.error('Резервная копия не удалась:', (e as Error).message); }
  };
  run();
  const t = setInterval(run, everyHours * 3600_000);
  t.unref();
  return () => clearInterval(t);
}
