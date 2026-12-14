import type { ReqStatus } from './types';

// Кто может менять статус заявки.
export type Actor = 'org' | 'student' | 'system';

// Таблица разрешённых переходов. Любой другой переход запрещён.
const ALLOWED: Record<Actor, Partial<Record<ReqStatus, ReqStatus[]>>> = {
  org: {
    submitted: ['seen', 'confirmed', 'proposed_other', 'declined'],
    seen: ['confirmed', 'proposed_other', 'declined'],
    proposed_other: ['declined'],
    confirmed: ['attended', 'no_show', 'declined'],
  },
  student: {
    submitted: ['withdrawn'],
    seen: ['withdrawn'],
    proposed_other: ['confirmed', 'withdrawn'], // школьник принимает или отклоняет другое время
    confirmed: ['withdrawn'],
  },
  system: {
    submitted: ['expired'],
    seen: ['expired'],
    proposed_other: ['expired'],
  },
};

export function canTransition(actor: Actor, from: ReqStatus, to: ReqStatus): boolean {
  return (ALLOWED[actor][from] ?? []).includes(to);
}

// Только эти статусы считаются «подтверждённым действием» для метрики.
// «Отправлено» и «просмотрено» НЕ считаются никогда.
export const COUNTS_AS_CONFIRMED: ReqStatus[] = ['confirmed', 'attended', 'no_show'];

export function isConfirmedForMetric(status: ReqStatus): boolean {
  return COUNTS_AS_CONFIRMED.includes(status);
}

// Эти статусы занимают место в слоте (для проверки вместимости).
export const HOLDS_SEAT: ReqStatus[] = ['confirmed', 'attended'];
