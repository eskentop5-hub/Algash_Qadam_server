// Точка выбранного населённого пункта из OpenStreetMap (Nominatim), если в КАТО и GeoNames координат нет.
// Берём точку только при однозначном совпадении: то же название и та же область (и район, если совпадений несколько).
// Иначе честно «не нашли»: карта тогда строится вокруг областного центра.
import { inKazakhstan } from './osm';
import { regionFromOsm } from './regions';

// Кириллица (рус. и каз.) → латиница, без регистра и знаков: «Белколь» и «Белкөл» → «belkol».
const TR: Record<string, string> = { а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm', н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ұ: 'u', ү: 'u', ф: 'f', х: 'kh', һ: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'y', і: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export function normName(s: string): string {
  return s.toLowerCase().split('').map((c) => TR[c] ?? c).join('')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`ʼ]/g, '')
    .replace(/q/g, 'k').replace(/gh/g, 'g').replace(/[iy]/g, 'i').replace(/[^a-z0-9]/g, '');
}

// «г.Кызылорда», «п.Жосалы», «с.Аксай» / «Қызылорда қ.», «Жосалы к.» → само название.
export const stripKind = (s: string) => s.trim()
  .replace(/^(г|п|с|а|ст|рп|пгт|с\/о|а\/о)\.\s*/i, '')
  .replace(/\s+(қ|к|а|с|ауылы|кенті|қаласы|селосы)\.?$/i, '')
  .trim();
const districtStem = (s: string) => normName(s.replace(/\b(район|ауданы|district|audany)\b/gi, '').replace(/(район|ауданы)/gi, ''));

export interface NomResult { lat: string; lon: string; name?: string; addresstype?: string; osm_type?: string; osm_id?: number; address?: Record<string, string> }
export interface LocateTarget { names: string[]; region: string; districts: string[] }
export type LocateResult = { found: true; lat: number; lon: number; osm: string } | { found: false; reason: 'none' | 'ambiguous'; n: number };

const PLACE_KEYS = ['city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'locality', 'suburb'];

export function pickSettlement(results: NomResult[], t: LocateTarget): LocateResult {
  const stems = [...new Set(t.names.map((n) => normName(stripKind(n))).filter((x) => x.length >= 2))];
  const dist = [...new Set(t.districts.map(districtStem).filter((x) => x.length >= 3))];
  let cand = results.filter((r) => {
    const lat = Number(r.lat); const lon = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inKazakhstan(lat, lon)) return false;
    const a = r.address ?? {};
    const names = [r.name ?? '', ...PLACE_KEYS.map((k) => a[k] ?? '')].map(normName).filter(Boolean);
    if (!names.some((n) => stems.includes(n))) return false;
    return regionFromOsm(a.state, a.city)?.id === t.region;
  });
  if (cand.length > 1 && dist.length) {
    const inDist = cand.filter((r) => { const c = normName(r.address?.county ?? r.address?.municipality ?? ''); return !!c && dist.some((d) => c.includes(d) || d.includes(c)); });
    if (inDist.length) cand = inDist;
  }
  // Одно и то же место как точка и как граница (node и relation) — это один пункт, если они ближе 3 км.
  if (cand.length > 1) {
    const [a] = cand;
    const near = cand.every((r) => Math.abs(Number(r.lat) - Number(a.lat)) < 0.03 && Math.abs(Number(r.lon) - Number(a.lon)) < 0.04);
    if (near) cand = [a];
  }
  if (cand.length !== 1) return { found: false, reason: cand.length ? 'ambiguous' : 'none', n: cand.length };
  const r = cand[0];
  return { found: true, lat: Number(Number(r.lat).toFixed(5)), lon: Number(Number(r.lon).toFixed(5)), osm: `${r.osm_type ?? 'node'}/${r.osm_id ?? 0}` };
}
