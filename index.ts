import { serve } from '@hono/node-server';
import { resolve } from 'node:path';
import { buildServer } from './server';
import { startAutoSync } from './autosync';
import { startBackups } from './backup';

const root = resolve(import.meta.dirname, '..');
const port = Number(process.env.PORT ?? 8787);
const { app, db } = buildServer({ root });
if (process.env.BACKUP_DIR) startBackups(db, process.env.BACKUP_DIR, Number(process.env.BACKUP_EVERY_HOURS ?? 24), Number(process.env.BACKUP_KEEP ?? 14));
else console.log('BACKUP_DIR не задан: резервные копии базы не делаются.');
if (process.env.AUTO_SYNC === '1') { startAutoSync(root, process.env.CATALOG_FILE ?? resolve(root, 'dist/catalog.json')); console.log('AUTO_SYNC: проверка источников раз в сутки включена'); }
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? '0.0.0.0' }, (i) => {
  console.log(`Первый шаг: http://localhost:${i.port}`);
  if (!process.env.ADMIN_KEY) console.log('ADMIN_KEY не задан: /api/admin/metrics отключён (метрику можно получить командой npm run metrics).');
});
