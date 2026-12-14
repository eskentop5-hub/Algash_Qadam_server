// 17 областей и 3 города республиканского значения. Астана, Алматы и Шымкент исключены по условию кейса:
// их нельзя выбрать как место ученика, но Астана остаётся точкой сравнения в анализе.
// Центры: административные центры (для карты, если точные координаты села неизвестны).
export interface Region {
  id: string;
  name: { ru: string; kk: string };
  capital: { ru: string; kk: string; lat: number; lon: number };
  excluded?: boolean;
  match: string[]; // корни названий для сопоставления с ответом OpenStreetMap (address.state)
}

export const REGIONS: Region[] = [
  { id: 'abai', name: { ru: 'область Абай', kk: 'Абай облысы' }, capital: { ru: 'Семей', kk: 'Семей', lat: 50.411, lon: 80.227 }, match: ['абай', 'abai', 'abay'] },
  { id: 'akmola', name: { ru: 'Акмолинская область', kk: 'Ақмола облысы' }, capital: { ru: 'Кокшетау', kk: 'Көкшетау', lat: 53.283, lon: 69.389 }, match: ['акмол', 'ақмол', 'akmol', 'aqmol'] },
  { id: 'aktobe', name: { ru: 'Актюбинская область', kk: 'Ақтөбе облысы' }, capital: { ru: 'Актобе', kk: 'Ақтөбе', lat: 50.283, lon: 57.167 }, match: ['актюб', 'актоб', 'ақтөб', 'aktob', 'aqtob'] },
  { id: 'almaty_region', name: { ru: 'Алматинская область', kk: 'Алматы облысы' }, capital: { ru: 'Конаев', kk: 'Қонаев', lat: 43.867, lon: 77.067 }, match: ['алматинская', 'алматы облысы', 'almaty region', 'almaty oblysy', 'almaty province'] },
  { id: 'atyrau', name: { ru: 'Атырауская область', kk: 'Атырау облысы' }, capital: { ru: 'Атырау', kk: 'Атырау', lat: 47.107, lon: 51.903 }, match: ['атырау', 'atyrau'] },
  { id: 'wko', name: { ru: 'Западно-Казахстанская область', kk: 'Батыс Қазақстан облысы' }, capital: { ru: 'Уральск', kk: 'Орал', lat: 51.233, lon: 51.367 }, match: ['западно-казах', 'батыс қазақ', 'west kazakh', 'batys'] },
  { id: 'zhambyl', name: { ru: 'Жамбылская область', kk: 'Жамбыл облысы' }, capital: { ru: 'Тараз', kk: 'Тараз', lat: 42.9, lon: 71.367 }, match: ['жамбыл', 'zhambyl', 'jambyl'] },
  { id: 'zhetysu', name: { ru: 'область Жетісу', kk: 'Жетісу облысы' }, capital: { ru: 'Талдыкорган', kk: 'Талдықорған', lat: 45.017, lon: 78.383 }, match: ['жетісу', 'жетысу', 'zhetysu', 'jetisu', 'zhetisu'] },
  { id: 'karaganda', name: { ru: 'Карагандинская область', kk: 'Қарағанды облысы' }, capital: { ru: 'Караганда', kk: 'Қарағанды', lat: 49.8, lon: 73.1 }, match: ['караганд', 'қарағанд', 'karagand', 'qaragand'] },
  { id: 'kostanay', name: { ru: 'Костанайская область', kk: 'Қостанай облысы' }, capital: { ru: 'Костанай', kk: 'Қостанай', lat: 53.214, lon: 63.624 }, match: ['костанай', 'қостанай', 'kostanay', 'qostanay'] },
  { id: 'kyzylorda', name: { ru: 'Кызылординская область', kk: 'Қызылорда облысы' }, capital: { ru: 'Кызылорда', kk: 'Қызылорда', lat: 44.853, lon: 65.509 }, match: ['кызылорд', 'қызылорд', 'kyzylorda', 'qyzylorda'] },
  { id: 'mangystau', name: { ru: 'Мангистауская область', kk: 'Маңғыстау облысы' }, capital: { ru: 'Актау', kk: 'Ақтау', lat: 43.65, lon: 51.167 }, match: ['мангист', 'маңғыстау', 'mangyst', 'mangghyst', 'mangist'] },
  { id: 'pavlodar', name: { ru: 'Павлодарская область', kk: 'Павлодар облысы' }, capital: { ru: 'Павлодар', kk: 'Павлодар', lat: 52.287, lon: 76.967 }, match: ['павлодар', 'pavlodar'] },
  { id: 'nko', name: { ru: 'Северо-Казахстанская область', kk: 'Солтүстік Қазақстан облысы' }, capital: { ru: 'Петропавловск', kk: 'Петропавл', lat: 54.875, lon: 69.163 }, match: ['северо-казах', 'солтүстік', 'north kazakh', 'soltustik'] },
  { id: 'turkestan', name: { ru: 'Туркестанская область', kk: 'Түркістан облысы' }, capital: { ru: 'Туркестан', kk: 'Түркістан', lat: 43.3, lon: 68.25 }, match: ['туркестан', 'түркістан', 'turkestan', 'turkistan'] },
  { id: 'ulytau', name: { ru: 'область Ұлытау', kk: 'Ұлытау облысы' }, capital: { ru: 'Жезказган', kk: 'Жезқазған', lat: 47.783, lon: 67.767 }, match: ['ұлытау', 'улытау', 'ulytau'] },
  { id: 'eko', name: { ru: 'Восточно-Казахстанская область', kk: 'Шығыс Қазақстан облысы' }, capital: { ru: 'Усть-Каменогорск', kk: 'Өскемен', lat: 49.95, lon: 82.617 }, match: ['восточно-казах', 'шығыс қазақ', 'east kazakh', 'shygys'] },
  { id: 'astana', name: { ru: 'Астана', kk: 'Астана' }, capital: { ru: 'Астана', kk: 'Астана', lat: 51.169, lon: 71.449 }, excluded: true, match: ['астана', 'astana', 'nur-sultan'] },
  { id: 'almaty', name: { ru: 'Алматы', kk: 'Алматы' }, capital: { ru: 'Алматы', kk: 'Алматы', lat: 43.238, lon: 76.889 }, excluded: true, match: ['алматы', 'almaty'] },
  { id: 'shymkent', name: { ru: 'Шымкент', kk: 'Шымкент' }, capital: { ru: 'Шымкент', kk: 'Шымкент', lat: 42.317, lon: 69.597 }, excluded: true, match: ['шымкент', 'shymkent'] },
];

export const PLACE_REGIONS = REGIONS.filter((r) => !r.excluded);
export const regionById = (id: string) => REGIONS.find((r) => r.id === id);

// Ответ OpenStreetMap (state и city) → регион. Город Алматы проверяем до области, чтобы не перепутать.
export function regionFromOsm(state: string | undefined, city?: string): Region | undefined {
  const s = (state ?? '').toLowerCase();
  const c = (city ?? '').toLowerCase();
  for (const id of ['astana', 'almaty', 'shymkent']) {
    const r = regionById(id)!;
    if (r.match.some((m) => s === m || s.startsWith(m + ' ') || c === m)) {
      if (id === 'almaty' && /обл|oblys|region|province/.test(s)) break;
      return r;
    }
  }
  return PLACE_REGIONS.find((r) => r.match.some((m) => s.includes(m)));
}

// Запрещённые места: три города и их окрестности в пределах городской черты (по названию).
const EXCLUDED_NAMES = ['астана', 'нур-султан', 'алматы', 'шымкент', 'astana', 'nur-sultan', 'almaty', 'shymkent'];
export function isExcludedPlace(name: string, region?: Region): boolean {
  if (region?.excluded) return true;
  const n = name.trim().toLowerCase();
  return EXCLUDED_NAMES.includes(n);
}
