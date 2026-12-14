// Список населённых пунктов из GeoNames (через npm all-the-cities, население от 1000, лицензия CC BY 4.0).
const c = require('all-the-cities');
const A = { '01': 'almaty_region', '03': 'akmola', '04': 'aktobe', '06': 'atyrau', '07': 'wko', '08': 'kyzylorda', '09': 'mangystau', '10': 'turkestan', '11': 'pavlodar', '12': 'karaganda', '13': 'kostanay', '14': 'kyzylorda', '15': 'eko', '16': 'nko', '17': 'zhambyl' };
const out = [];
for (const x of c.filter((x) => x.country === 'KZ')) {
  let r = A[x.adminCode];
  if (!r) continue; // 02 Алматы, 05 Астана, Шымкент и записи без области
  const [lon, lat] = x.loc.coordinates;
  // области, созданные в 2022 году: в GeoNames их ещё нет, относим по координатам (приблизительно, пользователь может исправить)
  if (r === 'almaty_region' && lat >= 44.0 && lon >= 77.5) r = 'zhetysu';
  if (r === 'eko' && (lon < 81.3 || (lat < 49.3 && lon < 83.0))) r = 'abai';
  if (r === 'karaganda' && lon < 71.5) r = 'ulytau';
  out.push({ n: x.name, r, lat: +lat.toFixed(4), lon: +lon.toFixed(4), p: x.population, g: x.cityId });
}
out.sort((a, b) => b.p - a.p);
const doc = { source: 'GeoNames (geonames.org) через npm-пакет all-the-cities, населённые пункты от 1000 жителей', license: 'CC BY 4.0, атрибуция: GeoNames', retrieved: '2026-12-12', note: 'Названия латиницей, как в GeoNames. Области Абай, Жетісу и Ұлытау отнесены по координатам приблизительно. Сёла меньше 1000 жителей ищутся через OpenStreetMap (Nominatim).', count: out.length, places: out };
require('fs').writeFileSync(process.argv[2], JSON.stringify(doc));
console.log(out.length, Object.entries(out.reduce((a, x) => (a[x.r] = (a[x.r] || 0) + 1, a), {})));
