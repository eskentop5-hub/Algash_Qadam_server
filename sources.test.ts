// Кандидаты, фото, пометки источников, «в цифрах» и безопасная проверка источников (sync).
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { stringify } from 'yaml';
import { buildCatalog } from '../shared/catalog';
import { opportunitySchema } from '../shared/schema';
import { catalogStats } from '../shared/stats';
import { canonicalUrl, readSources, type Source, type SyncState } from '../shared/sources';
import { robotsAllows, runSync, parseFeed } from '../scripts/sync-lib';

const NOW = new Date('2026-12-14T09:00:00+05:00');
const place = resolve(__dirname, '../config/place.json');

const opp = (over: Record<string, unknown> = {}, ev: Record<string, unknown> = {}) => ({
  id: 'x-club', kind: 'club', stage: 'try', scope: 'local',
  title: { ru: '[ТЕСТ] Кружок', kk: '[ТЕСТ] Үйірме' }, summary: { ru: 'Тестовая запись', kk: 'Тест жазбасы' },
  locality: { ru: 'Тест', kk: 'Тест' }, what_you_do: { ru: 'Прийти на занятие', kk: 'Сабаққа келу' },
  cost: { kind: 'unknown' }, skills: [], org: { id: 'x-org', name: '[ТЕСТ] Орг', type: 'ngo' },
  interests: ['tech'], grades: [11], languages: ['ru'], minor_safe: true, group_only: true, on_request: true, slots: [],
  evidence: { level: 'unverified', review: 'pending', source_url: 'https://example.org/page', source_note: 'Тестовая заметка об источнике', verified_at: '2026-12-10', ...ev },
  expires_at: '2027-02-01T00:00:00+05:00',
  ...over,
});

function tmpCatalog(files: Record<string, unknown>, cands: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'fs-cat-'));
  for (const d of ['opp', 'cand', 'photos', 'sync']) mkdirSync(join(root, d));
  for (const [f, v] of Object.entries(files)) writeFileSync(join(root, 'opp', f), stringify(v));
  for (const [f, v] of Object.entries(cands)) writeFileSync(join(root, 'cand', f), stringify(v));
  return root;
}
const build = (root: string, extra = {}) => buildCatalog({
  dir: join(root, 'opp'), candidatesDir: join(root, 'cand'), photosDir: join(root, 'photos'),
  registryFile: join(root, 'registry.yml'), syncStateFile: join(root, 'sync/state.json'), placeFile: place, now: NOW, ...extra,
});

describe('кандидаты', () => {
  it('кандидат без verified_by и с review: pending проходит', () => expect(opportunitySchema.safeParse(opp()).success).toBe(true));
  it('кандидат не может быть «официальный источник» или «подтверждено»', () => {
    expect(opportunitySchema.safeParse(opp({}, { level: 'public_source' })).success).toBe(false);
  });
  it('у кандидата не бывает verified_by: его не проверял участник команды', () => {
    expect(opportunitySchema.safeParse(opp({}, { verified_by: 'T1' })).success).toBe(false);
  });
  it('проверенной записи нужен verified_by', () => {
    expect(opportunitySchema.safeParse(opp({}, { review: undefined, level: 'public_source' })).success).toBe(false);
    expect(opportunitySchema.safeParse(opp({}, { review: undefined, level: 'public_source', verified_by: 'T1' })).success).toBe(true);
  });
  it('кандидаты лежат только в data/candidates, проверенные только в data/opportunities', () => {
    const r1 = build(tmpCatalog({ 'a.yml': opp() }));
    expect(r1.errors.join()).toMatch(/data\/candidates/);
    const r2 = build(tmpCatalog({}, { 'a.yml': opp({}, { review: undefined, level: 'public_source', verified_by: 'T1' }) }));
    expect(r2.errors.join()).toMatch(/только записи с review: pending/);
    const r3 = build(tmpCatalog({}, { 'a.yml': opp() }));
    expect(r3.errors).toEqual([]);
    expect(r3.catalog.items[0].evidence.review).toBe('pending');
  });
  it('настоящие кандидаты проекта проходят проверку и все ждут проверки', () => {
    const root = resolve(__dirname, '..');
    const r = buildCatalog({ dir: join(root, 'data/opportunities'), candidatesDir: join(root, 'data/candidates'), photosDir: join(root, 'public/photos'), registryFile: join(root, 'data/sources/registry.yml'), placeFile: place, now: NOW });
    expect(r.errors).toEqual([]);
    expect(r.catalog.items.length).toBeGreaterThan(0);
    for (const o of r.catalog.items.filter((x) => x.evidence.review === 'pending')) {
      expect(o.evidence.level).toBe('unverified');
      expect(o.evidence.source_url).toMatch(/^https:\/\//);
      expect(o.title.ru).not.toMatch(/ТЕСТ/);
    }
    expect(r.catalog.sync?.sources).toBeGreaterThan(0);
  });
});

describe('фото', () => {
  const photo = { file: 'org.webp', alt: { ru: 'Здание', kk: 'Ғимарат' }, source_url: 'https://example.org/p', attribution: 'Организация', license: 'given_with_permission', no_minors_without_consent: true };
  it('без файла фото сборка останавливается', () => {
    const r = build(tmpCatalog({}, { 'a.yml': opp({ photo }) }));
    expect(r.errors.join()).toMatch(/нет файла фото/);
  });
  it('фото больше 120 КБ не пропускается', () => {
    const root = tmpCatalog({}, { 'a.yml': opp({ photo }) });
    writeFileSync(join(root, 'photos/org.webp'), Buffer.alloc(130 * 1024));
    expect(build(root).errors.join()).toMatch(/больше 120 КБ/);
  });
  it('фото без источника или с несовершеннолетними без разрешения не проходит схему', () => {
    expect(opportunitySchema.safeParse(opp({ photo: { ...photo, source_url: undefined } })).success).toBe(false);
    expect(opportunitySchema.safeParse(opp({ photo: { ...photo, no_minors_without_consent: false } })).success).toBe(false);
  });
  it('лёгкое фото с источником проходит', () => {
    const root = tmpCatalog({}, { 'a.yml': opp({ photo }) });
    writeFileSync(join(root, 'photos/org.webp'), Buffer.alloc(20 * 1024));
    expect(build(root).errors).toEqual([]);
  });
});

describe('пометки из журнала источников', () => {
  const reg = { sources: [{ id: 'ex', name: 'Пример', owner: 'Пример', url: 'https://www.example.org/page/', method: 'page_watch', data_type: 'страница', kind: 'official', period_hours: 24, license_note: 'тест', enabled: true }] };
  const withState = (st: SyncState, o = opp()) => {
    const pend = (o.evidence as { review?: string }).review === 'pending';
    const root = pend ? tmpCatalog({}, { 'a.yml': o }) : tmpCatalog({ 'a.yml': o });
    writeFileSync(join(root, 'registry.yml'), stringify(reg));
    writeFileSync(join(root, 'sync/state.json'), JSON.stringify(st));
    return build(root).catalog.items[0];
  };
  it('страница изменилась после проверки: source_changed (ссылка сравнивается в каноническом виде)', () => {
    expect(withState({ sources: { ex: { hash: 'b', baseline_hash: 'a' } } }).flags).toEqual(['source_changed']);
  });
  it('источник недоступен: source_unavailable', () => {
    expect(withState({ sources: { ex: { unavailable: true, hash: 'b', baseline_hash: 'a' } } }).flags).toEqual(['source_unavailable']);
  });
  it('давно не проверяли: check_overdue (только у проверенных командой)', () => {
    const o = opp({}, { review: undefined, level: 'public_source', verified_by: 'T1', verified_at: '2026-09-01' });
    expect(withState({ sources: {} }, o).flags).toEqual(['check_overdue']);
  });
  it('без изменений пометок нет, а уровень доказательности не меняется', () => {
    const i = withState({ sources: { ex: { hash: 'a', baseline_hash: 'a' } } });
    expect(i.flags).toBeUndefined();
    expect(i.evidence.level).toBe('unverified');
  });
});

describe('возможности в цифрах', () => {
  it('пустой каталог: total 0, никаких выдуманных чисел', () => {
    const r = build(tmpCatalog({}));
    const st = catalogStats(r.catalog, NOW);
    expect(st.total).toBe(0);
    expect(st.byInterest).toEqual([]);
  });
  it('считает по этапам, проверенности и месту', () => {
    const r = build(tmpCatalog(
      { 'b.yml': opp({ id: 'b-ok', stage: 'learn', scope: 'out_of_region', interests: ['tech', 'energy'] }, { review: undefined, level: 'public_source', verified_by: 'T1' }) },
      { 'a.yml': opp(), 'c.yml': opp({ id: 'c-old', expires_at: '2026-12-01T00:00:00+05:00' }) },
    ));
    const st = catalogStats(r.catalog, NOW);
    expect(st.total).toBe(2); // истёкший не считается
    expect(st.byStage.try.pending).toBe(1);
    expect(st.byStage.learn.public_source).toBe(1);
    expect(st.byEvidence).toEqual({ confirmed: 0, public_source: 1, pending: 1 });
    expect(st.byInterest.find((x) => x.interest === 'tech')).toEqual({ interest: 'tech', local: 1, out_of_region: 1 });
    expect(st.stagesWithoutReviewed).toEqual(['try', 'practice', 'work']);
    expect(st.stagesWithoutConfirmed).toEqual(['learn', 'try', 'practice', 'work']);
  });
});

describe('реестр источников', () => {
  it('реестр проекта читается, автоматические источники только page_watch, ссылки https', () => {
    const s = readSources(resolve(__dirname, '../data/sources/registry.yml'));
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((x) => x.url.startsWith('https://'))).toBe(true);
    expect(s.filter((x) => x.enabled && x.method !== 'manual').every((x) => x.method === 'page_watch')).toBe(true);
    expect(s.every((x) => x.period_hours >= 6)).toBe(true);
  });
  it('каноническая ссылка: без якоря, utm и www', () => {
    expect(canonicalUrl('https://WWW.Example.org/a/?utm_source=x&id=2#top')).toBe('https://example.org/a?id=2');
  });
});

describe('robots.txt и разбор ленты', () => {
  it('уважает Disallow для всех и для нашего агента', () => {
    expect(robotsAllows('User-agent: *\nDisallow: /private', '/private/x')).toBe(false);
    expect(robotsAllows('User-agent: *\nDisallow: /private', '/news')).toBe(true);
    expect(robotsAllows('User-agent: *\nDisallow: /\nAllow: /news', '/news/1')).toBe(true);
    expect(robotsAllows('User-agent: FirstStepSourceCheck\nDisallow: /\n\nUser-agent: *\nDisallow:', '/a')).toBe(false);
  });
  it('разбирает RSS и Atom', () => {
    const rss = '<rss><channel><item><title><![CDATA[Олимпиада]]></title><link>https://u.kz/n/1</link><pubDate>Mon, 14 Dec 2026</pubDate></item></channel></rss>';
    const atom = '<feed><entry><title>День открытых дверей</title><link href="https://u.kz/n/2"/><updated>2026-12-14</updated></entry></feed>';
    expect(parseFeed(rss)).toEqual([{ title: 'Олимпиада', url: 'https://u.kz/n/1', date: 'Mon, 14 Dec 2026' }]);
    expect(parseFeed(atom)[0].url).toBe('https://u.kz/n/2');
  });
});

describe('sync против локального сервера', () => {
  let server: Server; let base = '';
  let page = '<html><body><h1>Кружки</h1><script>var t=Date.now()</script></body></html>';
  let fail500 = 0; let hits = 0;
  beforeAll(async () => {
    server = createServer((req, res) => {
      hits++;
      if (req.url === '/robots.txt') { res.end('User-agent: *\nDisallow: /closed'); return; }
      if (req.url === '/flaky') { if (fail500-- > 0) { res.statusCode = 500; res.end(); return; } res.end('<p>ок</p>'); return; }
      if (req.url === '/etag') {
        if (req.headers['if-none-match'] === '"v1"') { res.statusCode = 304; res.end(); return; }
        res.setHeader('etag', '"v1"'); res.end('<p>v1</p>'); return;
      }
      if (req.url === '/feed') {
        res.end(`<rss><channel>
          <item><title>Олимпиада по информатике</title><link>${base}/n/1?utm_source=rss</link></item>
          <item><title>День открытых дверей</title><link>${base}/n/2</link></item>
          <item><title>x</title><link>javascript:alert(1)</link></item>
        </channel></rss>`); return;
      }
      if (req.url === '/slow') { setTimeout(() => res.end('ok'), 500); return; }
      if (req.url === '/gone') { res.statusCode = 404; res.end(); return; }
      res.end(page);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const a = server.address(); base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });
  afterAll(() => server.close());

  const src = (id: string, path: string, method: Source['method'] = 'page_watch'): Source =>
    ({ id, name: id, owner: 'тест', url: base + path, method, data_type: 'тест', kind: 'official', period_hours: 24, license_note: 'тест', enabled: true });
  const run = (sources: Source[], state: SyncState, now = NOW, extra = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'fs-sync-'));
    return runSync({ sources, state, inboxDir: join(dir, 'inbox'), logFile: join(dir, 'log.jsonl'), now, allowHttp: true, timeoutMs: 200, retries: 2, backoffMs: 5, ...extra }).then((r) => ({ r, dir }));
  };

  it('page_watch: первая проверка ставит точку отсчёта, изменение текста замечается, скрипты не влияют', async () => {
    const state: SyncState = { sources: {} };
    await run([src('p', '/page')], state);
    const h1 = state.sources.p.hash;
    expect(state.sources.p.baseline_hash).toBe(h1);
    page = page.replace('Date.now()', 'Math.random()');
    const { r } = await run([src('p', '/page')], state, NOW, { force: true });
    expect(r[0].changed).toBe(false);
    page = page.replace('Кружки', 'Кружки и секции');
    const { r: r2 } = await run([src('p', '/page')], state, NOW, { force: true });
    expect(r2[0].changed).toBe(true);
    expect(state.sources.p.baseline_hash).toBe(h1); // точку отсчёта двигает только команда (review recheck)
  });
  it('не ходит чаще period_hours', async () => {
    const state: SyncState = { sources: { p: { last_attempt: new Date(+NOW - 3_600_000).toISOString() } } };
    const before = hits;
    const { r } = await run([src('p', '/page')], state);
    expect(r[0].status).toBe('not_due');
    expect(hits).toBe(before);
  });
  it('robots.txt запрещает: страницу не запрашивает', async () => {
    const state: SyncState = { sources: {} };
    const { r } = await run([src('c', '/closed')], state);
    expect(r[0].status).toBe('robots_disallow');
  });
  it('повторяет при 500 и в итоге успешно', async () => {
    fail500 = 2;
    const state: SyncState = { sources: {} };
    const { r } = await run([src('f', '/flaky')], state);
    expect(r[0].status).toBe('ok');
  });
  it('ETag: второй раз получает 304 и считает это успехом', async () => {
    const state: SyncState = { sources: {} };
    await run([src('e', '/etag')], state);
    const { r } = await run([src('e', '/etag')], state, NOW, { force: true });
    expect(r[0].status).toBe('not_modified');
    expect(state.sources.e.last_success).toBeTruthy();
  });
  it('таймаут и 404 считаются неудачей; после 3 подряд источник недоступен', async () => {
    const state: SyncState = { sources: {} };
    const t = await run([src('s', '/slow')], state, NOW, { retries: 0 });
    expect(t.r[0].status).toBe('timeout');
    await run([src('s', '/gone')], state, NOW, { force: true, retries: 0 });
    expect(state.sources.s.unavailable).toBe(false);
    await run([src('s', '/gone')], state, NOW, { force: true, retries: 0 });
    expect(state.sources.s.unavailable).toBe(true);
  });
  it('лента: новые пункты во входящие «ждёт проверки», без дублей и мусорных ссылок; журнал без личных данных', async () => {
    const state: SyncState = { sources: {} };
    const { r, dir } = await run([src('rss', '/feed', 'rss')], state);
    expect(r[0].newItems).toBe(2);
    const inbox = JSON.parse(readFileSync(join(dir, 'inbox/rss.json'), 'utf-8'));
    expect(inbox.map((i: { status: string }) => i.status)).toEqual(['pending_review', 'pending_review']);
    expect(inbox[0].url).not.toMatch(/utm_/);
    const again = await run([src('rss', '/feed', 'rss')], state, NOW, { force: true });
    expect(again.r[0].newItems).toBe(0);
    const log = readFileSync(join(dir, 'log.jsonl'), 'utf-8').trim().split('\n').map((l) => JSON.parse(l));
    expect(Object.keys(log[0]).sort()).toEqual(['at', 'changed', 'ms', 'new_items', 'source', 'status']);
    expect(existsSync(join(dir, 'inbox'))).toBe(true);
  });
  it('ручные источники не трогает', async () => {
    const state: SyncState = { sources: {} };
    const { r } = await run([{ ...src('m', '/page'), method: 'manual' }], state);
    expect(r[0]).toMatchObject({ status: 'manual', skipped: true });
  });
});
