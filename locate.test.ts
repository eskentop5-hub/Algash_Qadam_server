import { describe, expect, it } from 'vitest';
import { normName, pickSettlement, stripKind } from '../shared/locate';

const r = (name: string, state: string, lat: string, lon: string, county?: string, id = 1) =>
  ({ lat, lon, name, addresstype: 'village', osm_type: 'node', osm_id: id, address: { village: name, state, ...(county ? { county } : {}) } });

describe('точка села из OpenStreetMap', () => {
  it('убирает тип пункта из названий КАТО на двух языках', () => {
    expect(stripKind('п.Белколь')).toBe('Белколь');
    expect(stripKind('Белкөл к.')).toBe('Белкөл');
    expect(stripKind('г.Кызылорда')).toBe('Кызылорда');
    expect(normName('Белколь')).toBe(normName('Белкөл'));
  });

  it('берёт единственное совпадение в той же области', () => {
    const res = pickSettlement([r('Белколь', 'Кызылординская область', '44.90', '65.05'), r('Белколь', 'Акмолинская область', '52.1', '70.1', undefined, 2)],
      { names: ['п.Белколь', 'Белкөл к.'], region: 'kyzylorda', districts: [] });
    expect(res).toEqual({ found: true, lat: 44.9, lon: 65.05, osm: 'node/1' });
  });

  it('не берёт точку из другой области и чужое название', () => {
    expect(pickSettlement([r('Белколь', 'Акмолинская область', '52.1', '70.1')], { names: ['п.Белколь'], region: 'kyzylorda', districts: [] }).found).toBe(false);
    expect(pickSettlement([r('Белое', 'Кызылординская область', '44.9', '65.0')], { names: ['п.Белколь'], region: 'kyzylorda', districts: [] }).found).toBe(false);
  });

  it('два одноимённых села в области: выбирает по району, а без района честно «неоднозначно»', () => {
    const two = [r('Аксай', 'Кызылординская область', '45.1', '62.0', 'Кармакшинский район', 1), r('Аксай', 'Кызылординская область', '44.2', '67.0', 'Шиелийский район', 2)];
    const byDistrict = pickSettlement(two, { names: ['с.Аксай'], region: 'kyzylorda', districts: ['Шиелийский район', 'Шиелі ауданы'] });
    expect(byDistrict).toMatchObject({ found: true, osm: 'node/2' });
    expect(pickSettlement(two, { names: ['с.Аксай'], region: 'kyzylorda', districts: [] })).toEqual({ found: false, reason: 'ambiguous', n: 2 });
  });

  it('точка и граница одного села считаются одним местом', () => {
    const dup = [r('Жосалы', 'Кызылординская область', '45.4870', '64.0800', undefined, 1), { ...r('Жосалы', 'Кызылординская область', '45.4900', '64.0790', undefined, 9), osm_type: 'relation' }];
    expect(pickSettlement(dup, { names: ['п.Жосалы'], region: 'kyzylorda', districts: [] })).toMatchObject({ found: true, osm: 'node/1' });
  });

  it('точки за пределами Казахстана отбрасываются', () => {
    expect(pickSettlement([r('Белколь', 'Кызылординская область', '10', '10')], { names: ['п.Белколь'], region: 'kyzylorda', districts: [] }).found).toBe(false);
  });
});
