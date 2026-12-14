// Места ищутся в локальном индексе КАТО; GeoNames используется только как источник части координат.
// Поиск организаций остаётся отдельным сервисом OSM Overpass, с видимой атрибуцией рядом с картой.
import { regionFromOsm, isExcludedPlace, type Region } from '../shared/regions';
import type { Place } from './store';

export interface KatoSource { publisher: string; name: string; updated: string; retrieved: string; url: string; file_url: string; classifier_rows: number; indexed_locality_records: number; coordinate_matches: number; expected_check: { as_of: string; regions: number; cities: number; towns: number; villages: number; source: string }; kind_counts: Record<string, number>; kind_note: string; }
export interface KatoRegion { code: string; ru: string; kk: string; id: string }
export interface KatoDistrict { code: string; ru: string; kk: string; region_code: string }
export interface KatoPlace { code: string; ru: string; kk: string; kind: string; region_code: string; district_code: string; coordinates: [number, number, string, string] | null }
export interface KatoUnit { code: string; ru: string; kk: string; kind: string; region_code: string; district_code: string }
export interface KatoIndex { source: KatoSource; regions: KatoRegion[]; districts: KatoDistrict[]; places: KatoPlace[]; units: KatoUnit[] }
let katoMeta: Omit<KatoIndex, 'places' | 'units'> | null = null;
const katoPlaces = new Map<string, KatoPlace[]>();
export async function loadKato(regionCode?: string): Promise<KatoIndex> {
  if (!katoMeta) {
    const r = await fetch('/places-index.json');
    if (!r.ok) throw new Error(`kato_index_${r.status}`);
    katoMeta = await r.json() as Omit<KatoIndex, 'places' | 'units'>;
  }
  if (!regionCode) return { ...katoMeta, places: [], units: [] };
  if (!katoPlaces.has(regionCode)) {
    const r = await fetch(`/places/${encodeURIComponent(regionCode)}.json`);
    if (!r.ok) throw new Error(`kato_region_${r.status}`);
    const data = await r.json() as { region_code: string; places: KatoPlace[] };
    if (data.region_code !== regionCode) throw new Error('kato_region_mismatch');
    katoPlaces.set(regionCode, data.places);
    while (katoPlaces.size > 3) katoPlaces.delete(katoPlaces.keys().next().value!);
  }
  return { ...katoMeta, places: katoPlaces.get(regionCode)!, units: [] };
}

// Нормализация названий общая с сервером (shared/locate.ts): Жосалы → zhosaly, Белколь = Белкөл.
import { normName as norm } from '../shared/locate';
export { norm };

export function katoRegionById(index: KatoIndex, id: string) { return index.regions.find((r) => r.id === id); }
export function katoDistricts(index: KatoIndex, regionCode: string) { return index.districts.filter((d) => d.region_code === regionCode); }
export function searchKato(index: KatoIndex, query: string, regionCode = '', districtCode = '', limit = 20) {
  const q = query.trim();
  const n = norm(q);
  const out: ({ code: string; ru: string; kk: string; kind?: string; region_code: string; district_code: string; selectable: boolean; coordinates?: KatoPlace['coordinates'] })[] = [];
  const add = (x: { code: string; ru: string; kk: string; kind?: string; region_code: string; district_code?: string; coordinates?: KatoPlace['coordinates'] }, selectable: boolean) => {
    if ((regionCode && x.region_code !== regionCode) || (districtCode && x.district_code !== districtCode)) return;
    if (n && !x.code.includes(q) && !norm(x.ru).includes(n) && !norm(x.kk).includes(n)) return;
    out.push({ ...x, district_code: x.district_code ?? '', selectable });
  };
  for (const x of index.regions) add({ ...x, region_code: x.code }, false);
  for (const x of index.districts) add(x, false);
  for (const x of index.places) add(x, true);
  for (const x of index.units) add(x, false);
  const rank = (x: typeof out[number]) => {
    if (!n) return x.selectable ? 0 : 1;
    const names = [norm(x.ru), norm(x.kk)];
    if (x.code === q || names.includes(n)) return 0;
    if (x.code.startsWith(q) || names.some((a) => a.startsWith(n))) return 1;
    return 2;
  };
  return out.sort((a, b) => rank(a) - rank(b) || (a.selectable === b.selectable ? 0 : a.selectable ? -1 : 1) || a.code.localeCompare(b.code)).slice(0, limit);
}

let lastCall = 0;
async function politeFetch(url: string, timeoutMs = 20000, init: RequestInit = {}): Promise<Response> {
  const wait = 1100 - (Date.now() - lastCall);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

export interface OsmPlace extends Place { display: string; region_name?: string; excluded?: boolean; noRegion?: boolean }
const SETTLEMENT = new Set(['city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'locality', 'suburb', 'neighbourhood', 'quarter', 'administrative']);

export async function searchSettlement(q: string, lang: 'ru' | 'kk', regionHint?: Region): Promise<OsmPlace[]> {
  const query = regionHint ? `${q}, ${regionHint.name.ru}` : q;
  let r: Response | null = null;
  try { r = await fetch(`/api/live/search?lang=${lang}&q=${encodeURIComponent(query)}`); if (!r.ok) r = null; } catch { r = null; }
  if (!r) {
    r = await politeFetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=kz&addressdetails=1&limit=10&accept-language=${lang},ru&q=${encodeURIComponent(query)}`);
    if (!r.ok) throw new Error(`nominatim_${r.status}`);
  }
  const arr = await r.json() as { lat: string; lon: string; name?: string; display_name: string; addresstype?: string; type?: string; osm_type: string; osm_id: number; address?: Record<string, string> }[];
  const out: OsmPlace[] = [];
  for (const x of arr) {
    const kind = x.addresstype ?? x.type ?? '';
    if (!SETTLEMENT.has(kind)) continue;
    const a = x.address ?? {};
    const name = x.name || a.village || a.town || a.city || a.hamlet || x.display_name.split(',')[0];
    const reg = regionFromOsm(a.state, a.city);
    out.push({
      name, display: x.display_name, region: reg?.id ?? '', region_name: a.state, lat: +x.lat, lon: +x.lon, source: 'osm',
      osm: `${x.osm_type}/${x.osm_id}`, excluded: isExcludedPlace(name, reg), noRegion: !reg,
    });
  }
  return out;
}

// ---- организации рядом: сначала через наш сервер (общий кэш, Wikidata-контакты), иначе напрямую из Overpass ----
export { overpassQuery, toOrgs, type Org } from '../shared/osm';
import { overpassQuery, toOrgs, type Org, type OsmEl } from '../shared/osm';

const CACHE = 'fs:osm';
const WEEK = 7 * 86_400_000;
export interface OrgResult { orgs: Org[]; at: string; cached: boolean; via: 'server' | 'direct' | 'phone'; with_contacts?: number; stale?: boolean }
export async function findOrgs(dirId: string, filters: string[], lat: number, lon: number, radiusM: number): Promise<OrgResult> {
  const key = `${dirId}@${lat.toFixed(3)},${lon.toFixed(3)},${radiusM}`;
  let cache: Record<string, { at: string; orgs: Org[] }> = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch { /* */ }
  const save = (orgs: Org[], at: string) => {
    cache[key] = { at, orgs };
    const keys = Object.keys(cache);
    if (keys.length > 20) delete cache[keys[0]];
    try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch { /* переполнение: не кэшируем */ }
  };
  // 1. наш сервер
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 35000);
    const r = await fetch(`/api/live/orgs?dir=${encodeURIComponent(dirId)}&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&r=${radiusM}`, { signal: ctl.signal }).finally(() => clearTimeout(t));
    if (r.ok) {
      const j = await r.json() as { orgs: Org[]; at: string; cached: boolean; with_contacts: number; stale?: boolean };
      save(j.orgs, j.at);
      return { ...j, via: 'server' };
    }
  } catch { /* сервер недоступен: идём напрямую */ }
  // 2. напрямую в OpenStreetMap
  try {
    const res = await politeFetch('https://overpass-api.de/api/interpreter', 30000, { method: 'POST', body: new URLSearchParams({ data: overpassQuery(filters, lat, lon, radiusM) }) });
    if (!res.ok) throw new Error(`overpass_${res.status}`);
    const j = await res.json() as { elements: OsmEl[] };
    const orgs = toOrgs(j.elements); const at = new Date().toISOString();
    save(orgs, at);
    return { orgs, at, cached: false, via: 'direct' };
  } catch (e) {
    // 3. сохранённое на телефоне (до недели)
    const hit = cache[key];
    if (hit && Date.now() - +new Date(hit.at) < WEEK * 4) return { ...hit, cached: true, via: 'phone', stale: Date.now() - +new Date(hit.at) > WEEK };
    throw e;
  }
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Точка села из OpenStreetMap через наш сервер (/api/live/locate), если в КАТО координат нет.
// Сервер сам берёт название из КАТО по коду; принимается только однозначное совпадение в той же области.
export type Located = { found: true; lat: number; lon: number; osm: string } | { found: false };
const locating = new Map<string, Promise<Located>>();
export function locatePlace(kato: string): Promise<Located> {
  if (!/^\d{9}$/.test(kato)) return Promise.resolve({ found: false });
  if (!locating.has(kato)) {
    locating.set(kato, fetch(`/api/live/locate?kato=${kato}`)
      .then((r) => (r.ok ? r.json() : { found: false }))
      .then((j: { found?: boolean; lat?: number; lon?: number; osm?: string }) => (j.found && typeof j.lat === 'number' && typeof j.lon === 'number' ? { found: true as const, lat: j.lat, lon: j.lon, osm: j.osm ?? '' } : { found: false as const }))
      .catch(() => { locating.delete(kato); return { found: false as const }; }));
  }
  return locating.get(kato)!;
}
// Добавляет координаты к месту в памяти телефона, если школьник за это время не выбрал другое место.
export function withLocated(p: Place, l: Located): Place {
  return l.found ? { ...p, lat: l.lat, lon: l.lon, coordinateSource: `OpenStreetMap:${l.osm}`, located: 'osm' } : { ...p, located: 'none' };
}
