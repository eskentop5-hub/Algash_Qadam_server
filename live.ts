// Живые данные из интернета через наш сервер: организации (OpenStreetMap Overpass + Wikidata) и поиск сёл (Nominatim).
// Зачем через сервер: общий кэш для всех учеников (меньше нагрузки на бесплатные сервисы OSM), запасные серверы Overpass,
// корректный User-Agent по правилам Nominatim, и IP ученика не уходит третьим сторонам. Если наш сервер недоступен,
// браузер обращается к OSM напрямую (src/geo.ts).
import { Hono, type Context } from 'hono';
import type { DB } from './db';
import { DIRECTIONS } from '../shared/directions';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hasContacts, inKazakhstan, mergeWikidata, overpassQuery, toOrgs, wikidataContacts, type OsmEl, type Org } from '../shared/osm';
import { pickSettlement, stripKind, type NomResult } from '../shared/locate';
import { regionById } from '../shared/regions';

export interface LiveConfig {
  overpass?: string[];        // список серверов Overpass по порядку
  nominatim?: string;
  wikidata?: string;
  userAgent?: string;
  timeoutMs?: number;
  orgsTtlH?: number;          // сколько часов хранить ответ об организациях
  searchTtlH?: number;
  placesDir?: string;         // папка с индексом КАТО (places-index.json рядом, places/<код области>.json)
}
const DEF = {
  overpass: ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  nominatim: 'https://nominatim.openstreetmap.org',
  wikidata: 'https://www.wikidata.org/w/api.php',
  userAgent: 'FirstStep/0.3 (JUZ40 school career project; team SithOrder)',
  timeoutMs: 25_000, orgsTtlH: 24, searchTtlH: 24 * 30,
};

export interface LiveStatus { service: string; last_ok?: string; last_error?: string; last_error_at?: string }

export function createLive(db: DB, limit: (c: Context, name: string, max: number) => boolean, cfgIn: LiveConfig = {}, now = () => new Date()) {
  const cfg = { ...DEF, ...cfgIn };
  db.exec(`CREATE TABLE IF NOT EXISTS live_cache (key TEXT PRIMARY KEY, at TEXT NOT NULL, body TEXT NOT NULL)`);
  const status = new Map<string, LiveStatus>();
  const ok = (s: string) => status.set(s, { ...status.get(s), service: s, last_ok: now().toISOString() });
  const fail = (s: string, e: string) => status.set(s, { ...status.get(s), service: s, last_error: e.slice(0, 80), last_error_at: now().toISOString() });

  const getCache = (key: string, ttlH: number) => {
    const r = db.prepare('SELECT at, body FROM live_cache WHERE key=?').get(key) as { at: string; body: string } | undefined;
    if (!r) return null;
    return { at: r.at, body: r.body, fresh: +now() - +new Date(r.at) < ttlH * 3_600_000 };
  };
  const putCache = (key: string, body: string) => db.prepare('INSERT INTO live_cache(key, at, body) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at, body=excluded.body').run(key, now().toISOString(), body);

  const timed = async (url: string, init: RequestInit = {}) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), cfg.timeoutMs);
    try {
      const r = await fetch(url, { ...init, signal: ctl.signal, headers: { 'user-agent': cfg.userAgent, accept: 'application/json', ...(init.headers ?? {}) } });
      if (!r.ok) throw new Error(`http_${r.status}`);
      return await r.json();
    } catch (e) { throw new Error((e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message); } finally { clearTimeout(t); }
  };

  // Nominatim: не чаще 1 запроса в секунду со всего сервера.
  let nomLast = 0; let nomChain: Promise<unknown> = Promise.resolve();
  const nominatim = (url: string) => {
    const run = nomChain.then(async () => {
      const wait = 1100 - (Date.now() - nomLast);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      nomLast = Date.now();
      return timed(url);
    });
    nomChain = run.catch(() => null);
    return run;
  };

  async function overpass(q: string): Promise<OsmEl[]> {
    let last = 'no_server';
    for (const u of cfg.overpass) {
      try {
        const j = await timed(u, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'content-type': 'application/x-www-form-urlencoded' } }) as { elements?: OsmEl[] };
        ok(`overpass:${new URL(u).host}`);
        return j.elements ?? [];
      } catch (e) { last = (e as Error).message; fail(`overpass:${new URL(u).host}`, last); }
    }
    throw new Error(last);
  }

  async function enrich(orgs: Org[]): Promise<Org[]> {
    const ids = [...new Set(orgs.map((o) => o.wikidata).filter(Boolean))] as string[];
    if (!ids.length) return orgs;
    try {
      const all: Record<string, { claims?: Record<string, never[]> }> = {};
      for (let i = 0; i < ids.length; i += 50) {
        const u = `${cfg.wikidata}?action=wbgetentities&format=json&props=claims&ids=${ids.slice(i, i + 50).join('|')}`;
        const j = await timed(u) as { entities?: typeof all };
        Object.assign(all, j.entities ?? {});
      }
      ok('wikidata');
      return mergeWikidata(orgs, wikidataContacts(all));
    } catch (e) { fail('wikidata', (e as Error).message); return orgs; }
  }

  const app = new Hono();

  // Организации направления рядом с точкой. Ответ кэшируется на сервере на orgsTtlH часов.
  app.get('/api/live/orgs', async (c) => {
    if (!limit(c, 'live-orgs', 20)) return c.json({ error: 'rate_limited' }, 429);
    const dir = DIRECTIONS.find((d) => d.id === c.req.query('dir'));
    const lat = Number(c.req.query('lat')); const lon = Number(c.req.query('lon')); const r = Number(c.req.query('r'));
    if (!dir || !Number.isFinite(lat) || !Number.isFinite(lon) || !inKazakhstan(lat, lon) || ![10000, 15000, 40000].includes(r)) return c.json({ error: 'bad_input' }, 400);
    const key = `orgs:${dir.id}:${lat.toFixed(3)}:${lon.toFixed(3)}:${r}`;
    const cached = getCache(key, cfg.orgsTtlH);
    if (cached?.fresh) return c.json({ ...JSON.parse(cached.body), cached: true });
    try {
      const els = await overpass(overpassQuery(dir.osm, lat, lon, r));
      const orgs = await enrich(toOrgs(els));
      const body = { at: now().toISOString(), orgs, with_contacts: orgs.filter(hasContacts).length, sources: ['OpenStreetMap (ODbL)', ...(orgs.some((o) => o.sources.includes('wikidata')) ? ['Wikidata (CC0)'] : [])] };
      putCache(key, JSON.stringify(body));
      return c.json({ ...body, cached: false });
    } catch (e) {
      if (cached) return c.json({ ...JSON.parse(cached.body), cached: true, stale: true });
      return c.json({ error: 'upstream', detail: (e as Error).message }, 502);
    }
  });

  // Поиск населённого пункта. Только Казахстан. Кэш 30 дней.
  app.get('/api/live/search', async (c) => {
    if (!limit(c, 'live-search', 20)) return c.json({ error: 'rate_limited' }, 429);
    const q = (c.req.query('q') ?? '').trim().slice(0, 80);
    const lang = c.req.query('lang') === 'kk' ? 'kk' : 'ru';
    if (q.length < 2) return c.json({ error: 'bad_input' }, 400);
    const key = `search:${lang}:${q.toLowerCase()}`;
    const cached = getCache(key, cfg.searchTtlH);
    if (cached?.fresh) return c.json(JSON.parse(cached.body));
    try {
      const u = `${cfg.nominatim}/search?format=jsonv2&countrycodes=kz&addressdetails=1&limit=10&accept-language=${lang},ru&q=${encodeURIComponent(q)}`;
      const j = await nominatim(u);
      ok('nominatim');
      putCache(key, JSON.stringify(j));
      return c.json(j as object);
    } catch (e) {
      fail('nominatim', (e as Error).message);
      if (cached) return c.json(JSON.parse(cached.body));
      return c.json({ error: 'upstream' }, 502);
    }
  });

  // Точка населённого пункта по коду КАТО: название и область берём из нашего индекса КАТО (не из запроса),
  // ищем в OpenStreetMap (Nominatim) и принимаем только однозначное совпадение в той же области. Кэш 30 дней на код.
  // С сессией школьника не связывается и в базу заявок не пишется.
  const katoCache = new Map<string, { regions: { code: string; id: string; ru: string }[]; districts: { code: string; ru: string; kk: string }[]; places: Map<string, { ru: string; kk: string; district_code: string; region_code: string }> }>();
  const katoRegion = (regionCode: string) => {
    if (katoCache.has(regionCode)) return katoCache.get(regionCode)!;
    const dir = cfg.placesDir;
    if (!dir) return null;
    const idxFile = resolve(dir, '..', 'places-index.json'); const regFile = resolve(dir, `${regionCode}.json`);
    if (!existsSync(idxFile) || !existsSync(regFile)) return null;
    const idx = JSON.parse(readFileSync(idxFile, 'utf-8')) as { regions: { code: string; id: string; ru: string }[]; districts: { code: string; ru: string; kk: string }[] };
    const reg = JSON.parse(readFileSync(regFile, 'utf-8')) as { places: { code: string; ru: string; kk: string; district_code: string; region_code: string }[] };
    const v = { regions: idx.regions, districts: idx.districts, places: new Map(reg.places.map((p) => [p.code, p])) };
    katoCache.set(regionCode, v);
    return v;
  };
  app.get('/api/live/locate', async (c) => {
    if (!limit(c, 'live-locate', 10)) return c.json({ error: 'rate_limited' }, 429);
    const kato = c.req.query('kato') ?? '';
    if (!/^\d{9}$/.test(kato)) return c.json({ error: 'bad_input' }, 400);
    const data = katoRegion(`${kato.slice(0, 2)}0000000`);
    const p = data?.places.get(kato);
    const regionMeta = data?.regions.find((r) => r.code === p?.region_code);
    const region = regionMeta ? regionById(regionMeta.id) : undefined;
    if (!p || !region || region.excluded) return c.json({ error: 'unknown_place' }, 404);
    const key = `locate:${kato}`;
    const cached = getCache(key, cfg.searchTtlH);
    if (cached?.fresh) return c.json({ ...JSON.parse(cached.body), cached: true });
    const district = data!.districts.find((d) => d.code === p.district_code);
    const target = { names: [p.ru, p.kk], region: region.id, districts: district ? [district.ru, district.kk] : [] };
    try {
      let res = { found: false, reason: 'none', n: 0 } as ReturnType<typeof pickSettlement>;
      for (const name of [...new Set([stripKind(p.ru), stripKind(p.kk)])]) {
        const u = `${cfg.nominatim}/search?format=jsonv2&countrycodes=kz&addressdetails=1&limit=10&accept-language=ru&featureType=settlement&q=${encodeURIComponent(`${name}, ${region.name.ru}`)}`;
        res = pickSettlement(await nominatim(u) as NomResult[], target);
        if (res.found || res.reason === 'ambiguous') break;
      }
      ok('nominatim');
      const body = { ...res, source: 'OpenStreetMap (Nominatim), ODbL', at: now().toISOString() };
      putCache(key, JSON.stringify(body));
      return c.json({ ...body, cached: false });
    } catch (e) {
      fail('nominatim', (e as Error).message);
      if (cached) return c.json({ ...JSON.parse(cached.body), cached: true, stale: true });
      return c.json({ error: 'upstream' }, 502);
    }
  });

  // Состояние живых источников: когда последний раз удалось получить данные.
  app.get('/api/live/status', (c) => c.json({ services: [...status.values()], cache_entries: (db.prepare('SELECT COUNT(*) n FROM live_cache').get() as { n: number }).n }));

  return app;
}
