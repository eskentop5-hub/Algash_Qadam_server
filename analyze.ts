// Анализ введённых учеником достижений → направления по детерминированным правилам.
// Необязательный ИИ на сервере только кратко переформулирует причины уже рассчитанного результата.
import { DIRECTIONS, LEVEL_WEIGHT, OTHER_WEIGHTS, SUBJECT_WEIGHTS, type OlympiadLevel, type OtherKind, type Subject } from './directions';
import { INTERESTS, type Interest } from './types';

export interface AnalyzeInput {
  grade: 7 | 8 | 9 | 10 | 11;
  region: string;                          // id региона (без названия села)
  ent?: { score?: number; subjects: Subject[] };   // ЕНТ: балл 0–140 (если уже сдавал или пробный), профильные предметы
  ielts?: number;                          // 0–9
  sat?: number;                            // 400–1600
  olympiads: { subject: Subject; level: OlympiadLevel; place?: 1 | 2 | 3 }[];
  other: { kind: OtherKind; title: string }[];
  interests: Interest[];
}

export interface DirectionResult {
  id: string;
  fit: 'high' | 'medium' | 'low';
  reasons: { key: string; params?: Record<string, string | number> }[]; // ключи переводов, только из данных ученика
  ai_explanation?: string;                 // необязательная переформулировка причин правил; не влияет на направление и fit
}

export interface AnalyzeResult {
  engine: 'ai' | 'rules';
  model?: string;
  summary?: { key: string; params?: Record<string, string | number> }[];
  directions: DirectionResult[];
  notes: { key: string; params?: Record<string, string | number> }[];
}

export function analyzeRules(inp: AnalyzeInput): AnalyzeResult {
  const score: Record<string, number> = Object.fromEntries(DIRECTIONS.map((d) => [d.id, 0]));
  const reasons: Record<string, DirectionResult['reasons']> = Object.fromEntries(DIRECTIONS.map((d) => [d.id, []]));
  const add = (id: string, w: number, r: DirectionResult['reasons'][number]) => {
    if (!(id in score) || w <= 0) return;
    score[id] += w;
    if (!reasons[id].some((x) => x.key === r.key && JSON.stringify(x.params) === JSON.stringify(r.params))) reasons[id].push(r);
  };

  for (const s of inp.ent?.subjects ?? []) for (const [id, w] of Object.entries(SUBJECT_WEIGHTS[s] ?? {})) add(id, w!, { key: 'an.r.ent_subject', params: { s } });
  for (const o of inp.olympiads) {
    const lw = LEVEL_WEIGHT[o.level] + (o.place === 1 ? 1 : o.place ? 0.5 : 0);
    for (const [id, w] of Object.entries(SUBJECT_WEIGHTS[o.subject] ?? {})) add(id, w! * lw / 2, { key: 'an.r.olympiad', params: { s: o.subject, level: o.level } });
  }
  for (const o of inp.other) for (const [id, w] of Object.entries(OTHER_WEIGHTS[o.kind] ?? {})) add(id, w!, { key: 'an.r.other', params: { kind: o.kind } });
  for (const i of inp.interests) for (const d of DIRECTIONS) if (d.interests.includes(i)) add(d.id, 2, { key: 'an.r.interest', params: { i } });

  const ranked = DIRECTIONS.map((d) => ({ id: d.id, s: score[d.id] })).sort((a, b) => b.s - a.s || DIRECTIONS.findIndex((x) => x.id === a.id) - DIRECTIONS.findIndex((x) => x.id === b.id));
  const top = ranked[0]?.s ?? 0;
  const picked = top > 0 ? ranked.filter((r) => r.s > 0).slice(0, 4) : [];
  const directions: DirectionResult[] = picked.map((r) => ({
    id: r.id,
    fit: r.s >= top * 0.75 ? 'high' : r.s >= top * 0.4 ? 'medium' : 'low',
    reasons: reasons[r.id].slice(0, 4),
  }));

  const summary: AnalyzeResult['summary'] = [];
  if (inp.ent?.score != null) summary.push({ key: 'an.s.ent', params: { n: inp.ent.score } });
  if (inp.ielts != null) summary.push({ key: 'an.s.ielts', params: { n: inp.ielts } });
  if (inp.sat != null) summary.push({ key: 'an.s.sat', params: { n: inp.sat } });
  if (inp.olympiads.length) summary.push({ key: 'an.s.olymp', params: { n: inp.olympiads.length } });
  if (inp.other.length) summary.push({ key: 'an.s.other', params: { n: inp.other.length } });

  const notes: AnalyzeResult['notes'] = [];
  if (!directions.length) notes.push({ key: 'an.n.empty' });
  if ((inp.ielts ?? 0) >= 5.5 || (inp.sat ?? 0) > 0) notes.push({ key: 'an.n.english' });
  notes.push({ key: 'an.n.heuristic' });
  return { engine: 'rules', summary, directions, notes };
}

// Проверка и очистка ввода (браузер и сервер): границы баллов, длина текстов, без лишних полей.
export function cleanInput(raw: unknown): AnalyzeInput | null {
  const r = raw as Partial<AnalyzeInput> | null;
  if (!r || typeof r !== 'object') return null;
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
  const grade = r.grade === 7 || r.grade === 8 || r.grade === 9 || r.grade === 10 || r.grade === 11 ? r.grade : null;
  if (!grade || typeof r.region !== 'string' || !/^[a-z_]{2,20}$/.test(r.region)) return null;
  const subj = (s: unknown): s is Subject => typeof s === 'string' && s in SUBJECT_WEIGHTS;
  return {
    grade,
    region: r.region,
    ent: r.ent ? { score: num(r.ent.score, 0, 140), subjects: (r.ent.subjects ?? []).filter(subj).slice(0, 2) } : undefined,
    ielts: num(r.ielts, 0, 9),
    sat: num(r.sat, 400, 1600),
    olympiads: (Array.isArray(r.olympiads) ? r.olympiads : []).filter((o) => o && subj(o.subject) && o.level in LEVEL_WEIGHT)
      .slice(0, 10).map((o) => ({ subject: o.subject, level: o.level, place: o.place === 1 || o.place === 2 || o.place === 3 ? o.place : undefined })),
    other: (Array.isArray(r.other) ? r.other : []).filter((o) => o && o.kind in OTHER_WEIGHTS && typeof o.title === 'string')
      .slice(0, 10).map((o) => ({ kind: o.kind, title: o.title.slice(0, 80) })),
    interests: (Array.isArray(r.interests) ? r.interests : []).filter((i): i is Interest => (INTERESTS as readonly string[]).includes(i as string)).slice(0, 3),
  };
}
