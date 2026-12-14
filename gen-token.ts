// npm run token -- <org-id> [telegramChatId]
// Создаёт (или обновляет) секретную ссылку организатора в data/private/orgs.json и печатает её.
// org-id должен совпадать с org.id в карточках каталога.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [orgId, chat] = process.argv.slice(2);
if (!orgId || !/^[a-z0-9-]{2,40}$/.test(orgId)) {
  console.error('Использование: npm run token -- <org-id> [telegramChatId]\nПример: npm run token -- gorod-ecology');
  process.exit(1);
}
const file = resolve(import.meta.dirname, '../data/private/orgs.json');
mkdirSync(resolve(file, '..'), { recursive: true, mode: 0o700 });
if (process.platform !== 'win32') chmodSync(resolve(file, '..'), 0o700);
const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : { orgs: {} };
data.orgs ??= {};
const token = randomBytes(24).toString('base64url');
data.orgs[orgId] = { token, ...(chat ? { telegramChatId: chat } : {}) };
writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
// Organizer tokens grant access to requests; keep the file owner-readable only on POSIX.
if (process.platform !== 'win32') chmodSync(file, 0o600);
const base = process.env.PUBLIC_URL ?? 'http://localhost:8787';
console.log(`Организация ${orgId} подключена.\nСсылка организатора (отправьте ему лично, она даёт доступ к заявкам):\n${base}/app#/org/${token}`);
