// Новый путь: регионы, анализ по правилам и короткое ИИ-пояснение (fetch stub), геоданные, статистика.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeRules, cleanInput } from '../shared/analyze';
import { DIRECTIONS } from '../shared/directions';
import { PLACE_REGIONS, REGIONS, regionFromOsm, isExcludedPlace } from '../shared/regions';
import { analyzeWithAi } from '../server/analyzeAi';
import { norm } from '../src/geo';
import { overpassQuery, toOrgs, wikidataContacts, mergeWikidata } from '../shared/osm';

const base = { grade: 11 as const, region: 'kyzylorda', olympiads: [], other: [], interests: [] };

describe('регионы', () => {
  it('для сценария вне трёх крупнейших городов сохраняется список 17 областей', () => {
    expect(PLACE_REGIONS).toHaveLength(17);
    expect(REGIONS.filter((r) => r.excluded).map((r) => r.id).sort()).toEqual(['almaty', 'astana', 'shymkent']);
  });
  it('ответ OpenStreetMap сопоставляется с регионом, город Алматы не путается с областью', () => {
    expect(regionFromOsm('Кызылординская область')?.id).toBe('kyzylorda');
    expect(regionFromOsm('Қызылорда облысы')?.id).toBe('kyzylorda');
    expect(regionFromOsm('Алматинская область')?.id).toBe('almaty_region');
    expect(regionFromOsm('Алматы', 'Алматы')?.id).toBe('almaty');
    expect(regionFromOsm('область Абай')?.id).toBe('abai');
    expect(regionFromOsm('Ulytau Region')?.id).toBe('ulytau');
  });
  it('исключённые места нельзя выбрать', () => {
    expect(isExcludedPlace('Астана')).toBe(true);
    expect(isExcludedPlace('Шымкент')).toBe(true);
    expect(isExcludedPlace('Жосалы', regionFromOsm('Кызылординская область'))).toBe(false);
  });
  it('офлайн-список не содержит трёх исключённых городов, у каждой записи есть регион', () => {
    const p = JSON.parse(readFileSync(resolve(__dirname, '../data/places/kz-geonames.json'), 'utf-8')) as { places: { n: string; r: string }[]; license: string };
    expect(p.license).toMatch(/CC BY/);
    expect(p.places.some((x) => /astana|nur-sultan|almaty$|shymkent/i.test(x.n) && x.r !== 'almaty_region')).toBe(false);
    expect(p.places.every((x) => PLACE_REGIONS.some((r) => r.id === x.r))).toBe(true);
  });
});

describe('анализ по правилам', () => {
  it('без данных: направлений нет, честная заметка', () => {
    const r = analyzeRules(base);
    expect(r.directions).toEqual([]);
    expect(r.notes.map((n) => n.key)).toContain('an.n.empty');
  });
  it('математика и информатика + олимпиада по информатике → IT первым, причины из данных ученика', () => {
    const r = analyzeRules({ ...base, ent: { score: 112, subjects: ['math', 'informatics'] }, olympiads: [{ subject: 'informatics', level: 'region', place: 2 }] });
    expect(r.directions[0].id).toBe('it');
    expect(r.directions[0].fit).toBe('high');
    expect(r.directions[0].reasons.map((x) => x.key)).toEqual(expect.arrayContaining(['an.r.ent_subject', 'an.r.olympiad']));
    expect(r.summary?.find((x) => x.key === 'an.s.ent')?.params?.n).toBe(112);
  });
  it('биология и химия → медицина или агро', () => {
    const r = analyzeRules({ ...base, ent: { subjects: ['biology', 'chemistry'] } });
    expect(['medicine', 'agro']).toContain(r.directions[0].id);
  });
  it('интерес меняет порядок, не больше 4 направлений, только из списка', () => {
    const r = analyzeRules({ ...base, ent: { subjects: ['math', 'physics'] }, interests: ['energy'] });
    expect(r.directions[0].id).toBe('energy');
    expect(r.directions.length).toBeLessThanOrEqual(4);
    expect(r.directions.every((d) => DIRECTIONS.some((x) => x.id === d.id))).toBe(true);
  });
  it('IELTS или SAT даёт заметку про англоязычные программы, без выдуманных порогов', () => {
    const r = analyzeRules({ ...base, ielts: 6.5, ent: { subjects: ['math'] } });
    expect(r.notes.map((n) => n.key)).toContain('an.n.english');
  });
  it('очистка ввода: границы баллов, неизвестные предметы и интересы отбрасываются', () => {
    const c = cleanInput({ grade: 11, region: 'kyzylorda', ent: { score: 300, subjects: ['math', 'magic', 'physics', 'law'] }, ielts: 12, sat: 1200, olympiads: [{ subject: 'x', level: 'region' }], other: [{ kind: 'art', title: 'a'.repeat(200) }], interests: ['tech', 'hack'] });
    expect(c?.ent?.score).toBeUndefined();
    expect(c?.ent?.subjects).toEqual(['math', 'physics']);
    expect(c?.ielts).toBeUndefined();
    expect(c?.sat).toBe(1200);
    expect(c?.olympiads).toEqual([]);
    expect(c?.other[0].title.length).toBe(80);
    expect(c?.interests).toEqual(['tech']);
    expect(cleanInput({ grade: 6, region: 'kyzylorda' })).toBeNull();
  });
});

describe('ИИ-пояснение поверх анализа по правилам', () => {
  let lastBody: Record<string, unknown> = {}; let reply = '';
  const stubAnthropic = () => vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    lastBody = JSON.parse(String(init?.body));
    if (reply === 'HTTP500') return new Response('{}', { status: 500 });
    return new Response(JSON.stringify({ model: 'test-model', content: [{ type: 'text', text: reply }] }), { headers: { 'content-type': 'application/json' } });
  });
  afterEach(() => vi.unstubAllGlobals());
  const inp = { ...base, ent: { score: 100, subjects: ['math' as const, 'informatics' as const] }, other: [{ kind: 'project' as const, title: 'Проект Айдана Серикова' }] };

  it('без ключа ИИ не вызывается, работает анализ по правилам', async () => {
    const r = await analyzeWithAi(inp, 'ru', {});
    expect(r.engine).toBe('rules');
  });
  it('модель получает только результат правил и не меняет набор, fit и причины', async () => {
    const computed = analyzeRules(inp);
    reply = JSON.stringify({ explanations: [{ id: computed.directions[0].id, text: 'Это направление связано с указанными предметами и интересами.' }, { id: 'astrology', text: 'Вымышленный выбор' }] });
    stubAnthropic();
    const r = await analyzeWithAi(inp, 'ru', { apiKey: 'k', baseUrl: 'https://mock.invalid' });
    expect(r.engine).toBe('ai');
    expect(r.model).toBe('test-model');
    expect(r.directions.map((d) => d.id)).toEqual(computed.directions.map((d) => d.id));
    expect(r.directions.map((d) => d.fit)).toEqual(computed.directions.map((d) => d.fit));
    expect(r.directions.map((d) => d.reasons)).toEqual(computed.directions.map((d) => d.reasons));
    expect(r.directions[0].ai_explanation).toBe('Это направление связано с указанными предметами и интересами.');
    const sent = JSON.stringify(lastBody);
    expect(sent).not.toContain('Айдана');
    expect(sent).not.toContain('100');
    expect(sent).not.toContain('other_kinds');
    expect((lastBody.system as string)).toMatch(/Не меняй решения/);
  });
  it('не принимает пояснение о зарплате и сохраняет исходные правила', async () => {
    const computed = analyzeRules(inp);
    reply = JSON.stringify({ explanations: [{ id: computed.directions[0].id, text: 'Можно получить зарплату 900000 тенге.' }] });
    stubAnthropic();
    const r = await analyzeWithAi(inp, 'ru', { apiKey: 'k', baseUrl: 'https://mock.invalid' });
    expect(r.engine).toBe('rules');
    expect(r.directions).toEqual(computed.directions);
    expect(r.notes[0].key).toBe('an.n.ai_failed');
  });
  it('ошибка ИИ или мусор в ответе: честный откат на правила с пометкой', async () => {
    reply = 'HTTP500';
    stubAnthropic();
    const r1 = await analyzeWithAi(inp, 'ru', { apiKey: 'k', baseUrl: 'https://mock.invalid' });
    expect(r1.engine).toBe('rules');
    expect(r1.notes[0].key).toBe('an.n.ai_failed');
    reply = 'не JSON';
    stubAnthropic();
    const r2 = await analyzeWithAi(inp, 'ru', { apiKey: 'k', baseUrl: 'https://mock.invalid' });
    expect(r2.engine).toBe('rules');
  });
});

describe('геоданные', () => {
  it('поиск по латинским названиям работает с кириллицей', () => {
    expect(norm('Zhosaly')).toBe(norm('Жосалы'));
    expect(norm('Qyzylorda')).toBe(norm('Кызылорда'));
    expect(norm('Kyzylorda')).toBe(norm('Қызылорда'));
  });
  it('запрос Overpass: только объекты с названием, радиус и лимит', () => {
    const q = overpassQuery(['["amenity"="hospital"]'], 44.85, 65.5, 10000);
    expect(q).toContain('nwr(around:10000,44.85000,65.50000)["amenity"="hospital"]["name"];');
    expect(q).toMatch(/out center tags 120;$/);
  });
  it('ответ OSM: без названий и координат отбрасывается, дубли склеиваются, ссылки только http(s)', () => {
    const o = toOrgs([
      { type: 'node', id: 1, lat: 1, lon: 1, tags: { name: 'Больница', amenity: 'hospital', phone: '+7 700 123 45 67', website: 'javascript:alert(1)' } },
      { type: 'way', id: 2, center: { lat: 1.0001, lon: 1.0001 }, tags: { name: 'Больница', amenity: 'hospital' } },
      { type: 'node', id: 3, lat: 2, lon: 2, tags: { amenity: 'clinic' } },
      { type: 'node', id: 4, tags: { name: 'Без координат' } },
    ]);
    expect(o).toHaveLength(1);
    expect(o[0].contacts.website).toBeUndefined();
    expect(o[0].contacts.phones).toEqual(['+7 700 123 45 67']);
    expect(o[0].osmUrl).toBe('https://www.openstreetmap.org/node/1');
  });
});

describe('контакты из открытых данных', () => {
  it('телефоны, почта, сайт и соцсети из тегов OSM; кривые значения отбрасываются', () => {
    const [o] = toOrgs([{ type: 'node', id: 5, lat: 44.8, lon: 65.5, tags: { name: 'Колледж', amenity: 'college', 'contact:phone': '+7 7242 23-53-92; abc', email: 'info@college.kz', 'contact:email': 'плохо', 'contact:website': 'college.kz', 'contact:instagram': '@college_kz', 'contact:whatsapp': '+7 777 000 00 00', wikidata: 'Q42' } }]);
    expect(o.contacts.phones).toEqual(['+7 7242 23-53-92']);
    expect(o.contacts.emails).toEqual(['info@college.kz']);
    expect(o.contacts.website).toBe('https://college.kz/');
    expect(o.contacts.socials).toEqual([{ kind: 'instagram', url: 'https://instagram.com/college_kz' }, { kind: 'whatsapp', url: 'https://wa.me/77770000000' }]);
    expect(o.sources).toEqual(['osm']);
    expect(o.wikidata).toBe('Q42');
  });
  it('Wikidata дополняет официальным сайтом, телефоном и почтой; отмечается источник', () => {
    const [o] = toOrgs([{ type: 'node', id: 6, lat: 44.8, lon: 65.5, tags: { name: 'Университет', amenity: 'university', wikidata: 'Q1' } }]);
    expect(o.sources).toEqual([]);
    const wd = wikidataContacts({ Q1: { claims: { P856: [{ mainsnak: { datavalue: { value: 'https://korkyt.edu.kz' } } }], P1329: [{ mainsnak: { datavalue: { value: '+7 7242 26-17-25' } } }], P968: [{ mainsnak: { datavalue: { value: 'mailto:ksu@korkyt.kz' } } }] } } });
    const [m] = mergeWikidata([o], wd);
    expect(m.contacts.website).toBe('https://korkyt.edu.kz/');
    expect(m.contacts.phones).toEqual(['+7 7242 26-17-25']);
    expect(m.contacts.emails).toEqual(['ksu@korkyt.kz']);
    expect(m.sources).toEqual(['wikidata']);
  });
});

describe('официальная статистика', () => {
  const st = JSON.parse(readFileSync(resolve(__dirname, '../data/stats/kz.json'), 'utf-8')) as { datasets: Record<string, { publisher: string; source_url: string | null; source_note?: string; retrieved: string; values: Record<string, unknown> }> };
  it('у каждого набора есть издатель, дата и источник (или пояснение, почему ссылки нет)', () => {
    for (const [k, d] of Object.entries(st.datasets)) {
      expect(d.publisher).toBeTruthy();
      expect(d.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (d.source_url === null) expect(d.source_note).toMatch(/.{30,}/); // без ссылки нужно пояснение, почему
      else if (k === 'juz40_survey') expect(d.source_url).toMatch(/^https:\/\/digitalbusiness\.kz\//); // первичного отчёта нет: пересказ в СМИ, помечен в source_note
      else if (k === 'rent_city') expect(d.source_url).toMatch(/^https:\/\/www\.nur\.kz\//); // ставки рынка аренды, не официальная статистика: помечено в secondary_note
      else expect(d.source_url).toMatch(/^https:\/\/(stat\.gov\.kz|www\.gov\.kz)\//); // остальное только официальные государственные сайты
    }
  });
  it('аренда есть для тех же 20 регионов, что и зарплаты, значения положительные и по возрастанию комнат', () => {
    const wages = Object.keys(st.datasets.wage_region.values).sort();
    const rent = st.datasets.rent_city.values as Record<string, { r1: number; r2: number; r3: number } | number>;
    expect(Object.keys(rent).filter((k) => !k.startsWith('_')).sort()).toEqual(wages);
    for (const [k, v] of Object.entries(rent)) { if (k.startsWith('_')) continue; const r = v as { r1: number; r2: number; r3: number }; expect(r.r1).toBeGreaterThan(50000); expect(r.r1).toBeLessThanOrEqual(r.r2); expect(r.r2).toBeLessThanOrEqual(r.r3); }
    expect(rent._rent_growth_pct).toBe(13.6);
  });
  it('зарплаты есть для всех 20 регионов, средняя по стране между минимумом и максимумом', () => {
    const v = st.datasets.wage_region.values as Record<string, [number, number, number]>;
    expect(REGIONS.every((r) => v[r.id])).toBe(true);
    const avg = st.datasets.wage_national.values.average as number;
    const all = Object.values(v).map((x) => x[0]);
    expect(avg).toBeGreaterThan(Math.min(...all));
    expect(avg).toBeLessThan(Math.max(...all));
  });
  it('у каждого направления с отраслевой зарплатой есть число в наборе', () => {
    const v = st.datasets.wage_sector.values as Record<string, number>;
    for (const d of DIRECTIONS) if (d.sector) expect(v[d.sector]).toBeGreaterThan(0);
  });
});
