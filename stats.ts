// «Возможности в цифрах»: описательная статистика каталога. Только счёт записей, без процентов,
// трендов и «эффективности». Это не KPI продукта: формальная метрика одна (см. README, раздел «Метрика»).
// Работает и в браузере, и в тестах: тяжёлых зависимостей нет.
import { isOpen } from './matching';
import { INTERESTS, STAGES, type Catalog, type Interest, type Opportunity, type Stage } from './types';
import { REGIONS } from './regions';

export type EvGroup = 'confirmed' | 'public_source' | 'pending';
export const EV_GROUPS: EvGroup[] = ['confirmed', 'public_source', 'pending'];

export function evGroup(o: Opportunity): EvGroup {
  if (o.evidence.level === 'confirmed') return 'confirmed';
  if (o.evidence.level === 'public_source') return 'public_source';
  return 'pending'; // unverified и кандидаты: ждут проверки
}

export interface CatalogStats {
  total: number;                                       // актуальные (не истёкшие, не скрытые) записи
  byStage: Record<Stage, Record<EvGroup, number>>;
  byInterest: { interest: Interest; local: number; out_of_region: number }[]; // только интересы, где есть записи
  byEvidence: Record<EvGroup, number>;
  stagesWithoutConfirmed: Stage[];                     // нет ни одной записи, подтверждённой организацией
  stagesWithoutReviewed: Stage[];                      // нет ни одной записи, проверенной командой
  flagged: number;                                     // с пометкой «источник изменился / недоступен / давно не проверяли»
  generatedAt: string;
  syncLastSuccess: string | null;
  autoSources: number;
  byRegion: { id: string; total: number; byEvidence: Record<EvGroup, number> }[];
  onlineByEvidence: Record<EvGroup, number>;
}

export function catalogStats(c: Catalog, now: Date, hidden: string[] = []): CatalogStats {
  const candidates = c.items.filter((o) => !o.is_demo && !hidden.includes(o.id));
  const items = candidates.filter((o) => isOpen(o, now));
  const zero = (): Record<EvGroup, number> => ({ confirmed: 0, public_source: 0, pending: 0 });
  const byStage = Object.fromEntries(STAGES.map((s) => [s, zero()])) as Record<Stage, Record<EvGroup, number>>;
  const byEvidence = zero();
  const byRegion = REGIONS.map((r) => ({ id: r.id, total: 0, byEvidence: zero() }));
  const regionMap = new Map(byRegion.map((r) => [r.id, r]));
  const onlineByEvidence = zero();
  const inter = new Map<Interest, { local: number; out_of_region: number }>();
  for (const o of items) {
    const g = evGroup(o);
    byStage[o.stage][g]++;
    byEvidence[g]++;
    const region = o.geography?.reach !== 'online' && o.region ? regionMap.get(o.region) : undefined;
    if (region) { region.total++; region.byEvidence[g]++; }
    if (o.geography?.reach === 'online') onlineByEvidence[g]++;
    for (const i of o.interests) {
      const r = inter.get(i) ?? { local: 0, out_of_region: 0 };
      r[o.scope]++;
      inter.set(i, r);
    }
  }
  return {
    total: items.length,
    byStage,
    byInterest: INTERESTS.filter((i) => inter.has(i)).map((i) => ({ interest: i, ...inter.get(i)! })),
    byEvidence,
    stagesWithoutConfirmed: STAGES.filter((s) => byStage[s].confirmed === 0),
    stagesWithoutReviewed: STAGES.filter((s) => byStage[s].confirmed + byStage[s].public_source === 0),
    flagged: candidates.filter((o) => o.flags?.length).length,
    generatedAt: c.generated_at,
    syncLastSuccess: c.sync?.last_success ?? null,
    autoSources: c.sync?.auto ?? 0,
    byRegion,
    onlineByEvidence,
  };
}
