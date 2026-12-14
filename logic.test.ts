import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { buildCatalog } from '../shared/catalog';
import { matchOpportunities, isOpen, localWeekday, straightLineDistanceKm } from '../shared/matching';
import { buildRoute, compare } from '../shared/gaps';
import { canTransition, isConfirmedForMetric } from '../shared/requestState';
import type { Profile } from '../shared/types';

const NOW = new Date('2026-12-14T09:00:00+05:00');
const { catalog, errors } = buildCatalog({
  dir: resolve(__dirname, 'fixtures/catalog'),
  placeFile: resolve(__dirname, '../config/place.json'),
  allowDemo: true,
  now: NOW,
});
const items = catalog.items;
const base: Profile = { grade: 11, interests: ['industry'], goal: 'know', when: 'any', lang: 'ru' };

describe('каталог', () => {
  it('тестовые фикстуры проходят проверку', () => expect(errors).toEqual([]));
  it('is_demo запрещён в боевом режиме', () => {
    const r = buildCatalog({ dir: resolve(__dirname, 'fixtures/catalog'), placeFile: resolve(__dirname, '../config/place.json'), now: NOW });
    expect(r.errors.some((e) => e.includes('is_demo'))).toBe(true);
    expect(r.catalog.items).toHaveLength(0);
  });
});

describe('подбор', () => {
  it('просроченное не открыто', () => {
    const exp = items.find((i) => i.id === 'test-expired')!;
    expect(isOpen(exp, NOW)).toBe(false);
  });
  it('источник с изменением, недоступностью или просроченной проверкой не считается открытым', () => {
    const fresh = items.find((i) => i.id === 'test-open-day-industry')!;
    for (const flag of ['source_changed', 'source_unavailable', 'check_overdue'] as const) {
      expect(isOpen({ ...fresh, flags: [flag] }, NOW)).toBe(false);
      expect(matchOpportunities(base, [{ ...fresh, flags: [flag] }], NOW, { anyLanguage: true })).toHaveLength(0);
    }
  });
  it('ранжирует по интересу и объясняет причины', () => {
    const m = matchOpportunities(base, items, NOW, { anyLanguage: true });
    expect(m[0].item.id).toBe('test-open-day-industry');
    expect(m[0].reasons.map((r) => r.key)).toContain('reason.interest');
    expect(m.every((x) => x.item.scope)).toBe(true);
  });
  it('фильтрует рядом по радиусу и показывает прямое расстояние', () => {
    const baseItem = items.find((i) => i.id === 'test-open-day-industry')!;
    const near = { ...baseItem, geography: { reach: 'nearby' as const, lat: 44.85, lon: 65.5, coordinate_source: 'GeoNames' } };
    const place = { region: near.region ?? 'kyzylorda', lat: 44.8, lon: 65.5, katoCode: '431010000' };
    expect(matchOpportunities(base, [near], NOW, { reach: 'nearby', place, radiusKm: 25 })).toHaveLength(1);
    expect(matchOpportunities(base, [near], NOW, { reach: 'nearby', place, radiusKm: 25 })[0].distanceKm).toBeGreaterThan(0);
    expect(straightLineDistanceKm(place, { lat: 44.85, lon: 65.5 })).toBeLessThan(25);
    expect(matchOpportunities(base, [near], NOW, { reach: 'nearby', place: { ...place, lat: 40 }, radiusKm: 25 })).toHaveLength(0);
  });
  it('смена интереса меняет подбор', () => {
    const a = matchOpportunities({ ...base, interests: ['industry'] }, items, NOW, { anyLanguage: true }).map((m) => m.item.id);
    const b = matchOpportunities({ ...base, interests: ['agro'] }, items, NOW, { anyLanguage: true }).map((m) => m.item.id);
    expect(a).not.toEqual(b);
    expect(b).toContain('test-excursion-agro');
  });
  it('язык — жёсткий фильтр, если не просили показать всё', () => {
    const only = matchOpportunities({ ...base, interests: ['agro'], lang: 'ru' }, items, NOW);
    expect(only.find((m) => m.item.id === 'test-excursion-agro')).toBeUndefined();
    const kk = matchOpportunities({ ...base, interests: ['agro'], lang: 'kk' }, items, NOW);
    expect(kk.find((m) => m.item.id === 'test-excursion-agro')).toBeDefined();
  });
  it('класс — жёсткий фильтр', () => {
    const m = matchOpportunities({ ...base, grade: 9 }, items, NOW, { anyLanguage: true });
    expect(m.find((x) => x.item.id === 'test-open-day-industry')).toBeUndefined();
  });
  it('не проверенное не показывается как предложение', () => {
    const m = matchOpportunities({ ...base, interests: ['tech'] }, items, NOW, { anyLanguage: true });
    expect(m.find((x) => x.item.id === 'test-unverified-tech')).toBeUndefined();
  });
  it('выходные: день недели берётся из самой строки со смещением', () => {
    expect(localWeekday('2026-12-20T10:00:00+05:00')).toBe(0); // воскресенье
    const m = matchOpportunities({ ...base, when: 'weekend' }, items, NOW, { anyLanguage: true });
    expect(m[0].reasons.map((r) => r.key)).toContain('reason.when.weekend');
  });
  it('веса суммируются в 1', async () => {
    const { WEIGHTS } = await import('../shared/matching');
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});

describe('пробелы и маршрут', () => {
  it('для tech есть пробелы с причиной only_unverified и no_offer', () => {
    const r = buildRoute({ ...base, interests: ['tech'] }, items, NOW, 'local');
    expect(r.find((n) => n.stage === 'practice')?.gap).toBe('only_unverified');
    expect(r.find((n) => n.stage === 'work')?.gap).toBe('no_offer');
    expect(r.find((n) => n.stage === 'learn')?.best?.item.id).toBe('test-open-day-industry');
  });
  it('only_expired, если все предложения просрочены', () => {
    const r = buildRoute({ ...base, grade: 10, interests: ['energy'] }, items, NOW, 'local');
    expect(r.find((n) => n.stage === 'try')?.gap).toBe('only_expired');
  });
  it('сравнение дома и вне региона использует одну планку доказательств', () => {
    const c = compare(base, items, NOW);
    expect(c.home.find((n) => n.stage === 'learn')?.best).toBeDefined();
    expect(c.away.find((n) => n.stage === 'learn')?.best?.item.scope).toBe('out_of_region');
    expect(c.away.find((n) => n.stage === 'try')?.gap).toBe('no_offer');
  });
});

describe('статусы заявки', () => {
  it('организатор подтверждает, школьник не может', () => {
    expect(canTransition('org', 'submitted', 'confirmed')).toBe(true);
    expect(canTransition('student', 'submitted', 'confirmed')).toBe(false);
  });
  it('школьник может принять только предложенное другое время', () => {
    expect(canTransition('student', 'proposed_other', 'confirmed')).toBe(true);
    expect(canTransition('student', 'declined', 'confirmed')).toBe(false);
  });
  it('нельзя вернуть отказ в подтверждение', () => {
    expect(canTransition('org', 'declined', 'confirmed')).toBe(false);
  });
  it('в метрику идут только подтверждённые', () => {
    expect(isConfirmedForMetric('submitted')).toBe(false);
    expect(isConfirmedForMetric('seen')).toBe(false);
    expect(isConfirmedForMetric('confirmed')).toBe(true);
    expect(isConfirmedForMetric('attended')).toBe(true);
    expect(isConfirmedForMetric('declined')).toBe(false);
  });
});

describe('паспорт, навыки, «чего не хватает»', () => {
  it('валидатор отвергает неизвестный навык и запись без «что ты сделаешь»', async () => {
    const { opportunitySchema } = await import('../shared/schema');
    const good = JSON.parse(JSON.stringify(items.find((i) => i.evidence.level === 'confirmed')!));
    expect(opportunitySchema.safeParse(good).success).toBe(true);
    expect(opportunitySchema.safeParse({ ...good, skills: ['telepathy'] }).success).toBe(false);
    const { what_you_do: _w, ...noWhat } = good;
    expect(opportunitySchema.safeParse(noWhat).success).toBe(false);
  });

  it('каждая запись каталога имеет поля паспорта', () => {
    for (const o of items) {
      expect(o.what_you_do.ru.length).toBeGreaterThan(1);
      expect(['free', 'paid', 'funded', 'unknown']).toContain(o.cost.kind);
    }
  });

  it('missing: нет подтверждения организации и неизвестная стоимость названы честно', () => {
    const ms = matchOpportunities(base, items, NOW, { includeUnverified: true, anyLanguage: true });
    const pub = ms.find((m) => m.item.evidence.level === 'public_source');
    if (pub) expect(pub.missing.map((r) => r.key)).toContain('missing.confirm');
    const unk = ms.find((m) => m.item.cost.kind === 'unknown');
    if (unk) expect(unk.missing.map((r) => r.key)).toContain('missing.cost');
    const conf = ms.find((m) => m.item.evidence.level === 'confirmed');
    if (conf) expect(conf.missing.map((r) => r.key)).not.toContain('missing.confirm');
  });

  it('навыки из достижений влияют на объяснение, но не на порядок и оценки', () => {
    const a = matchOpportunities(base, items, NOW);
    const b = matchOpportunities(base, items, NOW, { skills: ['communication'] });
    expect(b.map((m) => m.item.id)).toEqual(a.map((m) => m.item.id));
    expect(b.map((m) => m.score)).toEqual(a.map((m) => m.score));
    expect(b.some((m) => m.reasons.some((r) => r.key === 'reason.skill'))).toBe(true);
    expect(a.some((m) => m.reasons.some((r) => r.key === 'reason.skill'))).toBe(false);
  });

  it('словарь навыков двуязычный и без дублей', async () => {
    const { SKILLS } = await import('../shared/skills');
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length);
    for (const s of SKILLS) { expect(s.name.ru).toBeTruthy(); expect(s.name.kk).toBeTruthy(); }
  });
});
