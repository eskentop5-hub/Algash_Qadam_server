// Реестр источников и журнал их проверки. Только сервер и скрипты (в браузер не попадает).
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';

// method:
//   rss        — официальная RSS/Atom-лента: новые записи попадают во входящие на проверку;
//   json       — официальный JSON (API или открытые данные) с массивом записей;
//   page_watch — только проверка, что официальная страница доступна и не изменилась (ETag, Last-Modified или хеш текста);
//   manual     — автоматического способа нет, команда проверяет руками.
export const sourceSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,60}$/),
  name: z.string().min(2).max(160),
  owner: z.string().min(2).max(160),
  url: z.string().url().startsWith('https://'),
  method: z.enum(['rss', 'json', 'page_watch', 'manual']),
  json_items_path: z.string().optional(),            // для json: путь к массиву, например "data.items"
  json_fields: z.object({ title: z.string(), url: z.string(), date: z.string().optional() }).optional(),
  data_type: z.string().min(2).max(120),             // что там лежит: новости, список кружков, страница программы
  kind: z.enum(['official', 'media']),
  period_hours: z.number().int().min(6).max(24 * 30), // не чаще раза в 6 часов: бережём чужой сервер
  license_note: z.string().min(2).max(300),
  enabled: z.boolean(),
  note: z.string().max(400).optional(),
}).superRefine((s, ctx) => {
  if (s.method === 'json' && (!s.json_items_path || !s.json_fields)) {
    ctx.addIssue({ code: 'custom', message: 'для json нужны json_items_path и json_fields', path: ['json_fields'] });
  }
});
export type Source = z.infer<typeof sourceSchema>;

export interface SourceState {
  last_attempt?: string;
  last_success?: string;
  last_status?: number | string;  // HTTP-код или код ошибки (timeout, robots_disallow…)
  etag?: string;
  last_modified?: string;
  hash?: string;                  // хеш текста страницы при последней успешной проверке
  baseline_hash?: string;         // хеш на момент последней проверки командой (npm run review -- recheck)
  failures?: number;              // подряд
  unavailable?: boolean;          // 3 неудачи подряд
  seen_urls?: string[];           // для лент: уже виденные ссылки (защита от дублей)
}
export interface SyncState { sources: Record<string, SourceState> }

export function readSources(file: string): Source[] {
  if (!existsSync(file)) return [];
  const doc = parse(readFileSync(file, 'utf-8')) as { sources?: unknown[] } | null;
  const list = doc?.sources ?? [];
  const out: Source[] = [];
  const ids = new Set<string>();
  list.forEach((raw, i) => {
    const r = sourceSchema.safeParse(raw);
    if (!r.success) throw new Error(`registry.yml sources[${i}]: ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
    if (ids.has(r.data.id)) throw new Error(`registry.yml: повторяется id ${r.data.id}`);
    ids.add(r.data.id);
    out.push(r.data);
  });
  return out;
}

export function readSyncState(file: string): SyncState {
  if (!existsSync(file)) return { sources: {} };
  try { return JSON.parse(readFileSync(file, 'utf-8')) as SyncState; } catch { return { sources: {} }; }
}

// Канонический вид ссылки: без #якоря, без utm-меток, без завершающего «/». Для сравнения и защиты от дублей.
export function canonicalUrl(u: string): string {
  try {
    const x = new URL(u);
    x.hash = '';
    for (const k of [...x.searchParams.keys()]) if (/^utm_|^fbclid$|^gclid$/i.test(k)) x.searchParams.delete(k);
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, '');
    if (x.pathname.length > 1 && x.pathname.endsWith('/')) x.pathname = x.pathname.slice(0, -1);
    return x.toString();
  } catch { return u; }
}

export function sourceForUrl(sources: Source[], url: string): Source | undefined {
  const c = canonicalUrl(url);
  return sources.find((s) => canonicalUrl(s.url) === c);
}
