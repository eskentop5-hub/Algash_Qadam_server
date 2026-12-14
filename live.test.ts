// Живые данные через наш сервер: Overpass с запасными серверами, Wikidata-контакты, Nominatim, кэш, проверка ввода.
// Внешние сервисы подменены локальными серверами (из среды тестов к настоящим доступа нет).
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { openDb } from '../server/db';
import { createApp } from '../server/app';
import type { Catalog } from '../shared/types';

const catalog: Catalog = { version: 't', generated_at: '2026-12-12T00:00:00Z', items: [], place: { id: 'x', name: { ru: 'x', kk: 'x' }, defaultLang: 'ru', utcOffset: '+05:00' } };
let hits: Record<string, number> = {};
let ua = '';
const mk = (handler: (path: string, body: string) => [number, unknown]) => {
  const s = createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const key = `${req.socket.localPort}`; hits[key] = (hits[key] ?? 0) + 1; ua = String(req.headers['user-agent']);
      const [code, json] = handler(req.url ?? '', b);
      res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(json));
    });
  });
  return s;
};
const servers: Server[] = [];
const listen = async (s: Server) => { servers.push(s); await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r())); const a = s.address(); return `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`; };
let urls: { bad: string; good: string; wd: string; nom: string };
let overpassBody = '';

beforeAll(async () => {
  urls = {
    bad: await listen(mk(() => [504, {}])),
    good: await listen(mk((_, body) => { overpassBody = decodeURIComponent(body); return [200, { elements: [
      { type: 'node', id: 1, lat: 44.85, lon: 65.5, tags: { name: 'Кызылординский университет', amenity: 'university', wikidata: 'Q1', 'contact:phone': '+7 7242 23-53-92' } },
      { type: 'node', id: 2, lat: 44.86, lon: 65.51, tags: { name: 'Колледж без контактов', amenity: 'college' } },
    ] }]; })),
    wd: await listen(mk(() => [200, { entities: { Q1: { claims: { P856: [{ mainsnak: { datavalue: { value: 'https://korkyt.edu.kz' } } }] } } } }])),
    nom: await listen(mk((path) => [200, [{ lat: '44.9', lon: '65.0', name: 'Белкол', display_name: 'Белкол, Кызылординская область', addresstype: 'village', osm_type: 'node', osm_id: 9, address: { state: 'Кызылординская область' }, _q: path }]])),
  };
});
afterAll(() => servers.forEach((s) => s.close()));

function setup() {
  const db = openDb(':memory:');
  const app = createApp({ db, getCatalog: () => catalog, getOrgs: () => ({}), live: { overpass: [`${urls.bad}/api/interpreter`, `${urls.good}/api/interpreter`], wikidata: `${urls.wd}/w/api.php`, nominatim: urls.nom, timeoutMs: 3000 } });
  return { app, db };
}

describe('живые организации', () => {
  it('первый сервер Overpass недоступен → берёт запасной; контакты из OSM и официальный сайт из Wikidata', async () => {
    hits = {};
    const { app } = setup();
    const r = await app.request('/api/live/orgs?dir=education&lat=44.853&lon=65.509&r=10000');
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.cached).toBe(false);
    expect(j.orgs).toHaveLength(2);
    const u = j.orgs.find((o: { name: string }) => o.name.startsWith('Кызылординский'));
    expect(u.contacts.phones).toEqual(['+7 7242 23-53-92']);
    expect(u.contacts.website).toBe('https://korkyt.edu.kz/');
    expect(u.sources).toEqual(['osm', 'wikidata']);
    expect(j.with_contacts).toBe(1);
    expect(overpassBody).toContain('around:10000,44.85300,65.50900');
    expect(ua).toMatch(/FirstStep/);
  });
  it('второй запрос из кэша сервера: к OSM не ходит', async () => {
    const { app } = setup();
    await app.request('/api/live/orgs?dir=medicine&lat=44.853&lon=65.509&r=15000');
    const before = { ...hits };
    const j = await (await app.request('/api/live/orgs?dir=medicine&lat=44.853&lon=65.509&r=15000')).json();
    expect(j.cached).toBe(true);
    expect(hits).toEqual(before);
  });
  it('проверка ввода: чужое направление, точка вне Казахстана, произвольный радиус', async () => {
    const { app } = setup();
    expect((await app.request('/api/live/orgs?dir=hack&lat=44.8&lon=65.5&r=10000')).status).toBe(400);
    expect((await app.request('/api/live/orgs?dir=it&lat=55.75&lon=37.6&r=10000')).status).toBe(400);
    expect((await app.request('/api/live/orgs?dir=it&lat=44.8&lon=65.5&r=999999')).status).toBe(400);
  });
  it('все серверы недоступны и кэша нет → 502, браузер пойдёт напрямую', async () => {
    const db = openDb(':memory:');
    const app = createApp({ db, getCatalog: () => catalog, getOrgs: () => ({}), live: { overpass: [`${urls.bad}/x`], timeoutMs: 2000 } });
    expect((await app.request('/api/live/orgs?dir=it&lat=44.8&lon=65.5&r=10000')).status).toBe(502);
  });
});

describe('живой поиск сёл', () => {
  it('Nominatim через сервер: только Казахстан, ответ кэшируется', async () => {
    const { app } = setup();
    const j = await (await app.request('/api/live/search?q=Белкол&lang=ru')).json();
    expect(j[0].name).toBe('Белкол');
    expect(j[0]._q).toContain('countrycodes=kz');
    const n = Object.values(hits).reduce((a, b) => a + b, 0);
    await app.request('/api/live/search?q=белкол&lang=ru');
    expect(Object.values(hits).reduce((a, b) => a + b, 0)).toBe(n);
    expect((await app.request('/api/live/search?q=a')).status).toBe(400);
  });
  it('статус живых источников показывает, когда данные получены', async () => {
    const { app } = setup();
    await app.request('/api/live/search?q=Жосалы');
    const st = await (await app.request('/api/live/status')).json();
    expect(st.services.some((s: { service: string; last_ok?: string }) => s.service === 'nominatim' && s.last_ok)).toBe(true);
  });
});

describe('точка села по коду КАТО (/api/live/locate)', () => {
  const placesDir = new URL('../public/places', import.meta.url).pathname;
  const mkApp = () => createApp({ db: openDb(':memory:'), getCatalog: () => catalog, getOrgs: () => ({}), live: { nominatim: urls.nom, timeoutMs: 3000, placesDir } });
  it('название берётся из КАТО, точка принимается при совпадении названия и области, ответ кэшируется', async () => {
    const app = mkApp();
    const before = hits[new URL(urls.nom).port] ?? 0;
    // п.Белколь, Кызылординская область (код из официального КАТО)
    const code = (await import('node:fs')).readFileSync(`${placesDir}/430000000.json`, 'utf-8').match(/"code":"(\d{9})","ru":"п\.Белколь"/)![1];
    const r = await app.request(`/api/live/locate?kato=${code}`, { headers: { 'x-forwarded-for': '1.1.1.1' } });
    const j = await r.json() as { found: boolean; lat: number; osm: string; source: string };
    expect(j).toMatchObject({ found: true, lat: 44.9, osm: 'node/9' });
    expect(j.source).toContain('OpenStreetMap');
    const again = await (await app.request(`/api/live/locate?kato=${code}`)).json() as { cached: boolean };
    expect(again.cached).toBe(true);
    expect((hits[new URL(urls.nom).port] ?? 0) - before).toBe(1);
  });
  it('неверный или неизвестный код и три города вне кейса отклоняются', async () => {
    const app = mkApp();
    expect((await app.request('/api/live/locate?kato=abc')).status).toBe(400);
    expect((await app.request('/api/live/locate?kato=430000001')).status).toBe(404);
    expect((await app.request('/api/live/locate?kato=711110000')).status).toBe(404); // район Астаны: вне кейса, мест в индексе нет
  });
});
