import { describe, expect, it } from 'vitest';
import { catalogStats } from '../shared/stats';
import type { Catalog, Opportunity } from '../shared/types';

const item = (over: Partial<Opportunity>): Opportunity => ({
  id: 'x', kind: 'club', stage: 'try', scope: 'local', title: { ru: 'x', kk: 'x' }, summary: { ru: 'x', kk: 'x' },
  locality: { ru: 'x', kk: 'x' }, what_you_do: { ru: 'x', kk: 'x' }, cost: { kind: 'unknown' }, skills: [],
  org: { id: 'x', name: 'x', type: 'ngo' }, interests: ['tech'], grades: [11], languages: ['ru'], minor_safe: true,
  group_only: true, on_request: true, slots: [], evidence: { level: 'public_source', source_note: 'x', verified_at: '2026-12-01' },
  expires_at: '2027-01-01T00:00:00+05:00', ...over,
});
const catalog = (...items: Opportunity[]): Catalog => ({
  version: 'x', generated_at: '2026-12-12T00:00:00.000Z', place: { id: 'kyzylorda', name: { ru: 'Кызылорда', kk: 'Қызылорда' }, defaultLang: 'ru', utcOffset: '+05:00' }, items,
});

describe('сводка покрытия каталога', () => {
  it('показывает все 20 верхнеуровневых территорий даже при пустом каталоге', () => {
    const stats = catalogStats(catalog(), new Date('2026-12-12T12:00:00Z'));
    expect(stats.byRegion).toHaveLength(20);
    expect(stats.byRegion.every((r) => r.total === 0)).toBe(true);
  });

  it('считает региональные записи отдельно от общенациональных онлайн-возможностей', () => {
    const stats = catalogStats(catalog(
      item({ id: 'local', region: 'kyzylorda', evidence: { level: 'confirmed', source_note: 'x', verified_at: '2026-12-01' } }),
      item({ id: 'online', region: undefined, geography: { reach: 'online' } }),
    ), new Date('2026-12-12T12:00:00Z'));
    expect(stats.byRegion.find((r) => r.id === 'kyzylorda')?.byEvidence.confirmed).toBe(1);
    expect(stats.onlineByEvidence.public_source).toBe(1);
    expect(stats.byRegion.find((r) => r.id === 'abai')?.total).toBe(0);
  });
});
