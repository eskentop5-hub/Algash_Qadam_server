import { existsSync, readFileSync } from 'node:fs';

// Приватные данные организаций (токены доступа и каналы уведомлений).
// Лежат в data/private/orgs.json, которого НЕТ в репозитории (.gitignore).
export interface OrgPrivate { token: string; telegramChatId?: string }
export type OrgMap = Record<string, OrgPrivate>;

export function loadOrgs(file: string): OrgMap {
  if (!existsSync(file)) return {};
  const raw = JSON.parse(readFileSync(file, 'utf-8')) as { orgs?: OrgMap };
  return raw.orgs ?? {};
}

export function orgIdByToken(orgs: OrgMap, token: string | undefined | null): string | null {
  if (!token || token.length < 20) return null;
  for (const [id, o] of Object.entries(orgs)) if (o.token === token) return id;
  return null;
}
