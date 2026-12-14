import type { Goal, Interest, Kind, Opportunity, Profile, Reach, Slot, When } from './types';

// ---------- Время ----------
// ISO-строки хранятся со смещением (+05:00). Дату и день недели берём из самой строки,
// поэтому результат не зависит от часового пояса устройства.
export function localWeekday(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = вс, 6 = сб
}
export const isWeekend = (iso: string) => [0, 6].includes(localWeekday(iso));

export function openSlots(item: Opportunity, now: Date): Slot[] {
  return item.slots.filter((s) => new Date(s.end) > now);
}

// Возможность «открыта», если не просрочена и есть будущий слот (или время назначает организатор).
export function isOpen(item: Opportunity, now: Date): boolean {
  if (item.flags?.some((f) => f === 'source_changed' || f === 'source_unavailable' || f === 'check_overdue')) return false;
  if (new Date(item.expires_at) <= now) return false;
  if (item.on_request) return true;
  return openSlots(item, now).length > 0;
}

export function nextSlot(item: Opportunity, now: Date): Slot | undefined {
  return openSlots(item, now).sort((a, b) => +new Date(a.start) - +new Date(b.start))[0];
}

// ---------- Веса: ЕДИНСТВЕННОЕ место, где они заданы ----------
// Это начальные эвристики. Они не подтверждены исследованием пользователей и будут меняться после тестов с людьми.
// Таблицу видно школьнику на карточке и на странице «Как это работает».
export const WEIGHTS = {
  interest: 0.45,
  format: 0.2,
  time: 0.15,
  evidence: 0.1,
  soon: 0.1,
} as const;

// Какой формат подходит под цель. 1 = хорошо подходит, 0.4 = частично, 0 = нет.
const FORMAT_FIT: Record<Goal, Partial<Record<Kind, number>>> = {
  know: { excursion: 1, open_day: 1, mentor_talk: 0.5, job_shadow: 0.4 },
  try: { job_shadow: 1, task: 1, internship: 1, excursion: 0.4, open_day: 0.4 },
  talk: { mentor_talk: 1, open_day: 0.5, job_shadow: 0.4 },
};

const EVIDENCE_SCORE = { confirmed: 1, public_source: 0.6, unverified: 0.2 } as const;

// Причина — это ключ перевода плюс параметры. Тексты на ru/kk лежат в i18n.
export interface Reason { key: string; params?: Record<string, string | number> }

export interface Match {
  item: Opportunity;
  score: number; // 0..1
  parts: { interest: number; format: number; time: number; evidence: number; soon: number };
  reasons: Reason[];     // почему подходит
  missing: Reason[];     // чего пока не хватает (честно, без выдумок)
  nextSlotId?: string;
  distanceKm?: number;
}

function timeFit(item: Opportunity, when: When, now: Date): { v: number; weekend?: boolean } {
  if (when === 'any') return { v: 1 };
  if (item.on_request) return { v: 0.5 };
  const slots = openSlots(item, now);
  if (slots.length === 0) return { v: 0 };
  const wantWeekend = when === 'weekend';
  const fits = slots.filter((s) => isWeekend(s.start) === wantWeekend);
  return fits.length ? { v: 1, weekend: wantWeekend } : { v: 0 };
}

function soonScore(item: Opportunity, now: Date): number {
  if (item.on_request) return 0.4;
  const s = nextSlot(item, now);
  if (!s) return 0;
  const days = Math.max(0, (+new Date(s.start) - +now) / 86_400_000);
  return 1 / (1 + days / 14);
}

export interface MatchOptions {
  anyLanguage?: boolean;
  includeUnverified?: boolean;
  skills?: string[];
  connectedOrgs?: string[]; // если задано, показываем только организации, подключённые к сервису (запись возможна)
  reach?: Reach;
  place?: { katoCode?: string; districtCode?: string; region: string; lat?: number; lon?: number };
  radiusKm?: 25 | 50 | 100;
}

export function straightLineDistanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180, R = 6371;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function matchesReach(item: Opportunity, reach: Reach, place: NonNullable<MatchOptions['place']>, radiusKm = 50): boolean {
  const g = item.geography;
  const kind = g?.reach ?? (item.scope === 'local' ? 'region' : 'other_regions');
  if (reach === 'other_regions') return kind === 'other_regions' || (kind !== 'online' && item.region !== place.region);
  if (reach === 'online') return kind === 'online';
  if (reach === 'region') return kind === 'region' && item.region === place.region;
  if (reach === 'district') return kind === 'district' && !!place.districtCode && g?.district_code === place.districtCode;
  if (reach === 'place') return kind === 'place' && !!place.katoCode && g?.kato_code === place.katoCode;
  if (reach === 'nearby') {
    if (kind !== 'nearby' || place.lat == null || place.lon == null || g?.lat == null || g.lon == null) return false;
    return straightLineDistanceKm({ lat: place.lat, lon: place.lon }, { lat: g.lat, lon: g.lon }) <= radiusKm;
  }
  return false;
}

// Главная функция подбора. Ранжируем возможности, а не школьников.
export function matchOpportunities(
  profile: Profile, items: Opportunity[], now: Date, opts: MatchOptions = {},
): Match[] {
  const out: Match[] = [];
  for (const item of items) {
    // жёсткие фильтры
    if (!isOpen(item, now)) continue;
    if (!item.grades.includes(profile.grade)) continue;
    if (!opts.anyLanguage && !item.languages.includes(profile.lang)) continue;
    if (!item.minor_safe) continue;
    if (opts.connectedOrgs && !opts.connectedOrgs.includes(item.org.id)) continue;
    if (item.evidence.level === 'unverified' && !opts.includeUnverified) continue;
    if (opts.reach && opts.place && !matchesReach(item, opts.reach, opts.place, opts.radiusKm)) continue;

    const common = item.interests.filter((i: Interest) => profile.interests.includes(i));
    const interest = profile.interests.length ? common.length / profile.interests.length : 0;
    if (interest === 0) continue; // без совпадения интереса не показываем

    const format = FORMAT_FIT[profile.goal][item.kind] ?? 0;
    const t = timeFit(item, profile.when, now);
    const evidence = EVIDENCE_SCORE[item.evidence.level];
    const soon = soonScore(item, now);

    const score =
      WEIGHTS.interest * interest + WEIGHTS.format * format + WEIGHTS.time * t.v +
      WEIGHTS.evidence * evidence + WEIGHTS.soon * soon;

    const reasons: Reason[] = [{ key: 'reason.interest', params: { list: common.join(',') } }];
    if (format >= 1) reasons.push({ key: `reason.goal.${profile.goal}` });
    if (t.v === 1 && profile.when !== 'any') reasons.push({ key: `reason.when.${profile.when}` });
    if (item.evidence.level === 'confirmed') reasons.push({ key: 'reason.confirmed' });
    let distanceKm: number | undefined;
    if (opts.reach) {
      if (opts.reach === 'nearby' && opts.place && opts.place.lat != null && opts.place.lon != null && item.geography?.lat != null && item.geography.lon != null) {
        distanceKm = straightLineDistanceKm({ lat: opts.place.lat, lon: opts.place.lon }, { lat: item.geography.lat, lon: item.geography.lon });
        reasons.push({ key: 'reason.distance', params: { km: Math.round(distanceKm) } });
      } else reasons.push({ key: `reason.reach.${opts.reach}` });
    }
    if (soon >= 0.6 && !item.on_request) reasons.push({ key: 'reason.soon' });

    // Навыки из достижений школьника влияют только на объяснение, не на порядок и не на оценку.
    const mine = (opts.skills ?? []).filter((k) => item.skills.includes(k));
    if (mine.length) reasons.push({ key: 'reason.skill', params: { list: mine.join(',') } });

    const missing: Reason[] = [];
    if (profile.when !== 'any' && t.v < 1) missing.push({ key: 'missing.time' });
    if (!item.languages.includes(profile.lang)) missing.push({ key: 'missing.lang' });
    if (item.evidence.level !== 'confirmed') missing.push({ key: item.evidence.level === 'public_source' ? 'missing.confirm' : 'missing.verify' });
    if (format < 1) missing.push({ key: `missing.format.${profile.goal}` });
    if (item.cost.kind === 'unknown') missing.push({ key: 'missing.cost' });
    if (interest < 1 && profile.interests.length > 1) missing.push({ key: 'missing.interest' });

    out.push({
      item, score, reasons, missing,
      parts: { interest, format, time: t.v, evidence, soon },
      nextSlotId: nextSlot(item, now)?.id,
      distanceKm,
    });
  }
  // при равенстве выше та, у которой раньше слот, затем по id (стабильный порядок)
  return out.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
}
