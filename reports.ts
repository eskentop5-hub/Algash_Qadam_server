// npm run reports: очередь сообщений «ошибка или устаревший срок» от школьников. Записи сами не меняются.
import { resolve } from 'node:path';
import { openDb } from '../server/db';
const db = openDb(process.env.DB_FILE ?? resolve(import.meta.dirname, '../data/app.db'));
const rows = db.prepare(`SELECT opportunity_id, reason, n, last_at FROM reports WHERE handled_at IS NULL ORDER BY n DESC, last_at DESC`).all() as { opportunity_id: string; reason: string; n: number; last_at: string }[];
if (!rows.length) console.log('Сообщений нет.');
for (const r of rows) console.log(`${r.n} × ${r.opportunity_id}: ${r.reason} (последнее ${r.last_at})`);
console.log('Что делать: проверить запись и источник, обновить YAML (verified_at, слоты, expires_at), затем npm run build.');
