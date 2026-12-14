// Разбор данных OpenStreetMap (Overpass) и Wikidata. Используется и на сервере, и в браузере (запасной путь).
// Контакты берутся только из открытых данных так, как их опубликовали: OSM-теги phone/email/website/contact:*,
// официальный сайт, телефон и почта из Wikidata (P856, P1329, P968). Ничего не угадывается и не генерируется.

export interface OrgContacts {
  phones: string[];
  emails: string[];
  website?: string;
  socials: { kind: 'instagram' | 'telegram' | 'whatsapp' | 'facebook' | 'vk' | 'youtube'; url: string }[];
}
export interface Org {
  id: string;            // node/123
  name: string;
  lat: number; lon: number;
  kind: string;          // amenity=college
  addr?: string;
  hours?: string;
  operator?: string;
  wikidata?: string;     // Q123
  contacts: OrgContacts;
  sources: ('osm' | 'wikidata')[]; // откуда контакты
  osmUrl: string;
  checked_at?: string;   // когда сервер получил данные
}
export interface OsmEl { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }

export function overpassQuery(filters: string[], lat: number, lon: number, radiusM: number, limit = 120): string {
  const parts = filters.map((f) => `nwr(around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)})${f}["name"];`).join('');
  return `[out:json][timeout:25];(${parts});out center tags ${limit};`;
}

const KIND_TAGS = ['amenity', 'office', 'industrial', 'man_made', 'power', 'healthcare', 'tourism', 'shop', 'railway', 'aeroway', 'craft'];
const split = (v?: string) => (v ? v.split(/\s*[;,]\s*/).map((x) => x.trim()).filter(Boolean) : []);
const httpUrl = (v?: string) => {
  if (!v) return undefined;
  const u = /^https?:\/\//i.test(v) ? v : /^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(v) ? `https://${v}` : '';
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x.toString() : undefined; } catch { return undefined; }
};
const phoneOk = (p: string) => /^\+?[\d\s()-]{6,20}$/.test(p);
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function social(kind: OrgContacts['socials'][number]['kind'], v?: string): OrgContacts['socials'][number] | null {
  if (!v) return null;
  const base: Record<string, string> = { instagram: 'https://instagram.com/', telegram: 'https://t.me/', facebook: 'https://facebook.com/', vk: 'https://vk.com/', youtube: 'https://youtube.com/', whatsapp: 'https://wa.me/' };
  let url = httpUrl(v);
  if (!url) {
    const handle = kind === 'whatsapp' ? v.replace(/[^\d]/g, '') : v.replace(/^@/, '').replace(/[^\w.]/g, '');
    if (!handle) return null;
    url = base[kind] + handle;
  }
  return { kind, url };
}

export function toOrgs(els: OsmEl[]): Org[] {
  const seen = new Set<string>();
  const out: Org[] = [];
  for (const e of els) {
    const t = e.tags ?? {};
    const lat = e.lat ?? e.center?.lat; const lon = e.lon ?? e.center?.lon;
    if (!t.name || lat == null || lon == null) continue;
    const key = `${t.name.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = KIND_TAGS.find((x) => t[x]);
    const addr = [t['addr:city'] && !t['addr:street'] ? t['addr:city'] : '', t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', ') || t['addr:full'];
    const phones = [...new Set([...split(t.phone), ...split(t['contact:phone']), ...split(t['contact:mobile'])].filter(phoneOk))].slice(0, 3);
    const emails = [...new Set([...split(t.email), ...split(t['contact:email'])].filter(emailOk))].slice(0, 2);
    const socials = ([
      social('instagram', t['contact:instagram']), social('telegram', t['contact:telegram']), social('whatsapp', t['contact:whatsapp']),
      social('facebook', t['contact:facebook']), social('vk', t['contact:vk']), social('youtube', t['contact:youtube']),
    ].filter(Boolean) as OrgContacts['socials']);
    const website = httpUrl(t.website) ?? httpUrl(t['contact:website']) ?? httpUrl(t.url);
    const has = phones.length || emails.length || website || socials.length;
    out.push({
      id: `${e.type}/${e.id}`, name: t['name:ru'] || t.name, lat, lon,
      kind: k ? `${k}=${t[k]}` : '', addr: addr || undefined, hours: t.opening_hours, operator: t.operator,
      wikidata: /^Q\d+$/.test(t.wikidata ?? '') ? t.wikidata : undefined,
      contacts: { phones, emails, website, socials },
      sources: has ? ['osm'] : [],
      osmUrl: `https://www.openstreetmap.org/${e.type}/${e.id}`,
    });
  }
  return out;
}

// Wikidata wbgetentities → официальный сайт (P856), телефон (P1329), почта (P968).
interface WdClaim { mainsnak?: { datavalue?: { value?: unknown } } }
export function wikidataContacts(entities: Record<string, { claims?: Record<string, WdClaim[]> }>): Record<string, Partial<OrgContacts>> {
  const out: Record<string, Partial<OrgContacts>> = {};
  for (const [q, ent] of Object.entries(entities)) {
    const vals = (p: string) => (ent.claims?.[p] ?? []).map((c) => c.mainsnak?.datavalue?.value).filter((v): v is string => typeof v === 'string');
    const site = vals('P856').map(httpUrl).find(Boolean);
    const phones = vals('P1329').filter(phoneOk);
    const emails = vals('P968').map((v) => v.replace(/^mailto:/i, '')).filter(emailOk);
    if (site || phones.length || emails.length) out[q] = { website: site, phones, emails };
  }
  return out;
}

export function mergeWikidata(orgs: Org[], wd: Record<string, Partial<OrgContacts>>): Org[] {
  return orgs.map((o) => {
    const w = o.wikidata ? wd[o.wikidata] : undefined;
    if (!w) return o;
    const c = o.contacts;
    const merged: OrgContacts = {
      phones: [...new Set([...c.phones, ...(w.phones ?? [])])].slice(0, 3),
      emails: [...new Set([...c.emails, ...(w.emails ?? [])])].slice(0, 2),
      website: c.website ?? w.website,
      socials: c.socials,
    };
    return { ...o, contacts: merged, sources: [...new Set([...o.sources, 'wikidata' as const])] };
  });
}

export const hasContacts = (o: Org) => o.contacts.phones.length > 0 || o.contacts.emails.length > 0 || !!o.contacts.website || o.contacts.socials.length > 0;

// Границы Казахстана с запасом: запросы за пределами страны не принимаем.
export const inKazakhstan = (lat: number, lon: number) => lat > 40.3 && lat < 55.7 && lon > 46.2 && lon < 87.6;
