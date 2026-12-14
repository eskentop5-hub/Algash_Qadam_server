import { isOpen, matchOpportunities, type Match } from './matching';
import type { Opportunity, Profile, Scope, Stage } from './types';
import { STAGES } from './types';

export type GapReason = 'no_offer' | 'only_expired' | 'only_unverified';

export interface RouteNode {
  stage: Stage;
  best?: Match;       // лучшая проверенная открытая возможность на этом этапе
  more: number;       // сколько ещё вариантов на этапе
  gap?: GapReason;    // если best нет: почему
}

// Маршрут: для каждого этапа берём лучшую проверенную открытую возможность.
// Если её нет, возвращаем пробел с причиной. Пробел не закрашивается выдуманным текстом.
export function buildRoute(
  profile: Profile, items: Opportunity[], now: Date, scope: Scope,
): RouteNode[] {
  const scoped = items.filter((i) => i.scope === scope);
  const ranked = matchOpportunities(profile, scoped, now, { anyLanguage: true });
  return STAGES.map((stage) => {
    const here = ranked.filter((m) => m.item.stage === stage);
    if (here.length) return { stage, best: here[0], more: here.length - 1 };

    // объясняем, почему пусто
    const sameInterest = scoped.filter(
      (i) => i.stage === stage && i.interests.some((x) => profile.interests.includes(x)),
    );
    const openHere = sameInterest.filter((i) => isOpen(i, now) && i.grades.includes(profile.grade));
    let gap: GapReason = 'no_offer';
    if (openHere.length) gap = 'only_unverified'; // открытые есть, но ни одна не проверена
    else if (sameInterest.length) gap = 'only_expired'; // были, но срок прошёл или класс не подходит
    return { stage, more: 0, gap };
  });
}

// Сравнение «дома / вне региона» для одного профиля.
export function compare(profile: Profile, items: Opportunity[], now: Date) {
  return {
    home: buildRoute(profile, items, now, 'local'),
    away: buildRoute(profile, items, now, 'out_of_region'),
  };
}
