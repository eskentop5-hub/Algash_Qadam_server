import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { searchKato, type KatoIndex } from '../src/geo';

const index = JSON.parse(readFileSync(resolve(__dirname, '../data/places/kz-kato.json'), 'utf-8')) as KatoIndex;

describe('национальный индекс КАТО', () => {
  it('сохраняет все строки исходного классификатора по раздельным типам объектов', () => {
    expect(index.source.classifier_rows).toBe(15585);
    expect(index.regions).toHaveLength(20); // 17 областей и 3 города республиканского значения
    expect(index.districts).toHaveLength(195);
    expect(index.places).toHaveLength(index.source.indexed_locality_records);
    const codes = [...index.regions, ...index.districts, ...index.places, ...index.units].map((x) => x.code);
    expect(codes).toHaveLength(index.source.classifier_rows);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('ищет название на русском, казахском, латиницей и по точному коду КАТО', () => {
    for (const query of ['Семей', 'Семей қ.', 'Semey', '101010000']) {
      expect(searchKato(index, query, '100000000').some((x) => x.code === '101010000' && x.selectable)).toBe(true);
    }
  });

  it('находит район по названию и коду в иерархии выбранной области', () => {
    expect(searchKato(index, 'Абай ауданы', '100000000').some((x) => x.code === '103200000')).toBe(true);
    expect(searchKato(index, '103200000', '100000000').some((x) => x.code === '103200000')).toBe(true);
  });

  it('не назначает координаты неизвестной или неоднозначной точке', () => {
    expect(index.source.coordinate_matches).toBe(128);
    expect(index.places.filter((x) => x.coordinates).every((x) => x.coordinates?.[2] === 'GeoNames' && x.coordinates[3])).toBe(true);
    expect(index.places.some((x) => !x.coordinates)).toBe(true);
  });
});
