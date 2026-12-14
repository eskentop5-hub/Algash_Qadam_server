// Безопасная проверка открытых источников. Используется в scripts/sync.ts и в тестах.
// Что делает: уважает robots.txt, ходит не чаще period_hours, ставит таймаут, повторяет с паузой,
// присылает If-None-Match / If-Modified-Since, не качает больше 2 МБ, не собирает личные данные.
// Чего НЕ делает: не подтверждает записи сама, не меняет уровень доказательности, не обходит
// авторизацию, CAPTCHA и ограничения сайта, не ходит по ссылкам вглубь (никакого массового скрейпинга).
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { canonicalUrl, type Source, type SourceState, type SyncState } from '../shared/sources';

export const USER_AGENT = 'FirstStepSourceCheck/0.2 (school project; team SithOrder)';
const MAX_BYTES = 2 * 1024 * 1024;
const FAILS_TO_UNAVAILABLE = 3;

export interface InboxItem {
  source_id: string;
  title: string;
  url: string;
  date?: string;
  found_at: string;
  status: 'pending_review';
}

export interface SyncOptions {
  sources: Source[];
  state: SyncState;
  inboxDir: string;
  logFile: string;
  now?: Date;
  force?: boolean;
  only?: string;
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
  allowHttp?: boolean; // только тесты с локальным сервером
}

export interface SourceResult { id: string; status: string; changed?: boolean; newItems?: number; skipped?: boolean }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchLimited(url: string, headers: Record<string, string>, timeoutMs: number): Promise<{ status: number; headers: Headers; body: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, ...headers }, signal: ctl.signal, redirect: 'follow' });
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { await reader.cancel(); throw new Error('too_large'); }
        chunks.push(value);
      }
    }
    return { status: res.status, headers: res.headers, body: Buffer.concat(chunks).toString('utf-8') };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('timeout');
    throw e;
  } finally { clearTimeout(timer); }
}

// Повтор только при сбое сети, 429 и 5xx. 4xx (кроме 429) не повторяем.
async function fetchWithRetry(url: string, headers: Record<string, string>, o: Required<Pick<SyncOptions, 'timeoutMs' | 'retries' | 'backoffMs'>>) {
  let last: unknown;
  for (let i = 0; i <= o.retries; i++) {
    try {
      const r = await fetchLimited(url, headers, o.timeoutMs);
      if (r.status === 429 || r.status >= 500) {
        last = new Error(`http_${r.status}`);
        const ra = Number(r.headers.get('retry-after'));
        if (i < o.retries) await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : o.backoffMs * 3 ** i, 60_000));
        continue;
      }
      return r;
    } catch (e) {
      last = e;
      if ((e as Error).message === 'too_large') break;
      if (i < o.retries) await sleep(o.backoffMs * 3 ** i);
    }
  }
  throw last instanceof Error ? last : new Error('fetch_failed');
}

// Простой разбор robots.txt: правила для «*» и для нашего агента. Disallow по префиксу пути, Allow длиннее — сильнее.
export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; p: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (key === 'disallow' || key === 'allow') && val) cur.rules.push({ allow: key === 'allow', p: val });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && USER_AGENT.toLowerCase().startsWith(a)));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  let best: { allow: boolean; len: number } | null = null;
  for (const g of use) for (const r of g.rules) {
    const pref = r.p.replace(/\*.*$/, '').replace(/\$$/, '');
    if (path.startsWith(pref) && (!best || pref.length > best.len || (pref.length === best.len && r.allow))) best = { allow: r.allow, len: pref.length };
  }
  return best ? best.allow : true;
}

// Текст страницы без разметки, скриптов и пробелов: так хеш не меняется от счётчиков и рекламы в коде.
export function pageText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

export function parseFeed(xml: string): { title: string; url: string; date?: string }[] {
  const out: { title: string; url: string; date?: string }[] = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  for (const b of blocks) {
    const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(b)?.[1] ?? '');
    const link = decode(/<link[^>]*>([\s\S]*?)<\/link>/i.exec(b)?.[1] ?? '') || (/<link[^>]*href="([^"]+)"/i.exec(b)?.[1] ?? '');
    const date = decode(/<(pubDate|updated|published)[^>]*>([\s\S]*?)<\/\1>/i.exec(b)?.[2] ?? '') || undefined;
    if (title && link) out.push({ title, url: link, date });
  }
  return out;
}

function pick(obj: unknown, path: string): unknown {
  return path.split('.').filter(Boolean).reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Record<string, unknown>)[k] : undefined), obj);
}

// Проверка пункта перед записью во входящие: только заголовок, ссылка и дата. Ничего про людей.
export function validItem(it: { title: string; url: string }, allowHttp = false): boolean {
  if (typeof it.title !== 'string' || it.title.length < 3 || it.title.length > 300) return false;
  if (typeof it.url !== 'string') return false;
  return allowHttp ? /^https?:\/\//.test(it.url) : /^https:\/\//.test(it.url);
}

export async function runSync(opts: SyncOptions): Promise<SourceResult[]> {
  const now = opts.now ?? new Date();
  const cfg = { timeoutMs: opts.timeoutMs ?? 15_000, retries: opts.retries ?? 2, backoffMs: opts.backoffMs ?? 2_000 };
  const robotsCache = new Map<string, string | null>();
  const results: SourceResult[] = [];
  mkdirSync(opts.inboxDir, { recursive: true });
  mkdirSync(dirname(opts.logFile), { recursive: true });

  for (const src of opts.sources) {
    if (opts.only && src.id !== opts.only) continue;
    if (!src.enabled || src.method === 'manual') { results.push({ id: src.id, status: 'manual', skipped: true }); continue; }
    const st: SourceState = (opts.state.sources[src.id] ??= {});
    if (!opts.force && st.last_attempt && +now - +new Date(st.last_attempt) < src.period_hours * 3_600_000) {
      results.push({ id: src.id, status: 'not_due', skipped: true });
      continue;
    }
    if (!opts.allowHttp && !src.url.startsWith('https://')) { results.push({ id: src.id, status: 'https_required', skipped: true }); continue; }
    const t0 = Date.now();
    st.last_attempt = now.toISOString();
    let res: SourceResult = { id: src.id, status: 'error' };
    try {
      const u = new URL(src.url);
      if (!robotsCache.has(u.origin)) {
        try {
          const r = await fetchWithRetry(`${u.origin}/robots.txt`, {}, { ...cfg, retries: 0 });
          robotsCache.set(u.origin, r.status === 200 ? r.body : null);
        } catch { robotsCache.set(u.origin, null); }
      }
      const robots = robotsCache.get(u.origin);
      if (robots && !robotsAllows(robots, u.pathname + u.search)) throw new Error('robots_disallow');

      const headers: Record<string, string> = {};
      if (st.etag) headers['if-none-match'] = st.etag;
      if (st.last_modified) headers['if-modified-since'] = st.last_modified;
      const r = await fetchWithRetry(src.url, headers, cfg);
      st.last_status = r.status;
      if (r.status === 304) {
        res = { id: src.id, status: 'not_modified', changed: false, newItems: 0 };
      } else if (r.status !== 200) {
        throw new Error(`http_${r.status}`);
      } else {
        st.etag = r.headers.get('etag') ?? undefined;
        st.last_modified = r.headers.get('last-modified') ?? undefined;
        if (src.method === 'page_watch') {
          const h = createHash('sha256').update(pageText(r.body)).digest('hex').slice(0, 16);
          const changed = !!st.hash && st.hash !== h;
          st.hash = h;
          st.baseline_hash ??= h; // первая проверка становится точкой отсчёта
          res = { id: src.id, status: 'ok', changed, newItems: 0 };
        } else {
          let items: { title: string; url: string; date?: string }[] = [];
          if (src.method === 'rss') items = parseFeed(r.body);
          else {
            const arr = pick(JSON.parse(r.body), src.json_items_path ?? '');
            if (!Array.isArray(arr)) throw new Error('json_shape');
            const f = src.json_fields!;
            items = arr.map((x) => ({ title: String(pick(x, f.title) ?? ''), url: String(pick(x, f.url) ?? ''), date: f.date ? String(pick(x, f.date) ?? '') || undefined : undefined }));
          }
          const seen = new Set(st.seen_urls ?? []);
          const fresh: InboxItem[] = [];
          for (const it of items) {
            if (!validItem(it, opts.allowHttp)) continue;
            const c = canonicalUrl(it.url);
            if (seen.has(c)) continue;
            seen.add(c);
            fresh.push({ source_id: src.id, title: it.title.slice(0, 300), url: c, date: it.date, found_at: now.toISOString(), status: 'pending_review' });
          }
          st.seen_urls = [...seen].slice(-2000);
          if (fresh.length) {
            const f = join(opts.inboxDir, `${src.id}.json`);
            const prev = existsSync(f) ? (JSON.parse(readFileSync(f, 'utf-8')) as InboxItem[]) : [];
            writeFileSync(f, JSON.stringify([...prev, ...fresh], null, 2));
          }
          res = { id: src.id, status: 'ok', changed: fresh.length > 0, newItems: fresh.length };
        }
      }
      st.last_success = now.toISOString();
      st.failures = 0;
      st.unavailable = false;
    } catch (e) {
      const code = (e as Error).message || 'error';
      st.last_status = code;
      st.failures = (st.failures ?? 0) + 1;
      st.unavailable = st.failures >= FAILS_TO_UNAVAILABLE;
      res = { id: src.id, status: code };
    }
    results.push(res);
    // журнал без личных данных: только источник, итог и время
    appendFileSync(opts.logFile, `${JSON.stringify({ at: now.toISOString(), source: src.id, status: res.status, changed: res.changed ?? null, new_items: res.newItems ?? 0, ms: Date.now() - t0 })}\n`);
  }
  return results;
}
