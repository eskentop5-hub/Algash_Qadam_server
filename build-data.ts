// Копирует официальную статистику и список населённых пунктов в public/ (их читает браузер),
// проверяет, что у каждого набора есть источник и даты, и предупреждает, если вышла новая публикация.
// npm run stats — только проверка и напоминание.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const stats = JSON.parse(readFileSync(resolve(root, 'data/stats/kz.json'), 'utf-8')) as { datasets: Record<string, { source_url: string | null; publisher: string; retrieved: string; next_publication?: string; values: object }> };
const today = new Date().toISOString().slice(0, 10);
let bad = 0;
for (const [k, d] of Object.entries(stats.datasets)) {
  if (!d.publisher || !d.retrieved || !d.values) { console.error(`✗ ${k}: нет publisher/retrieved/values`); bad++; }
  if (d.source_url === undefined) { console.error(`✗ ${k}: нет source_url (null допустим только с пояснением source_note)`); bad++; }
  if (d.next_publication && d.next_publication <= today) console.warn(`⚠ ${k}: по графику ${d.next_publication} вышла новая публикация. Обновите числа в data/stats/kz.json (источник: ${d.source_url})`);
  else if (d.next_publication) console.log(`• ${k}: данные актуальны до следующей публикации ${d.next_publication}`);
}
if (bad) process.exit(1);
if (process.argv.includes('--check')) process.exit(0);
mkdirSync(resolve(root, 'public'), { recursive: true });
writeFileSync(resolve(root, 'public/stats.json'), JSON.stringify(stats));
const places = JSON.parse(readFileSync(resolve(root, 'data/places/kz-kato.json'), 'utf-8'));
const placesDir = resolve(root, 'public/places');
mkdirSync(placesDir, { recursive: true });
const { source, regions, districts, places: allPlaces } = places;
writeFileSync(resolve(root, 'public/places-index.json'), JSON.stringify({ source, regions, districts }));
for (const region of regions) {
  const localityRows = allPlaces.filter((place: { region_code: string }) => place.region_code === region.code);
  writeFileSync(resolve(placesDir, `${region.code}.json`), JSON.stringify({ region_code: region.code, places: localityRows }));
}
console.log(`Статистика: ${Object.keys(stats.datasets).length} наборов, строки КАТО: ${places.source.classifier_rows}, конечные записи КАТО в поиске: ${places.source.indexed_locality_records}, совпадения координат GeoNames: ${places.source.coordinate_matches}`);
