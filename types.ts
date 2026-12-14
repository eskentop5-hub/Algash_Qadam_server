// Общие типы. Их используют и сервер, и браузер, поэтому здесь нет ничего тяжёлого.

export type Lang = 'ru' | 'kk';
export const LANGS: Lang[] = ['kk', 'ru'];

export const INTERESTS = [
  'tech', 'industry', 'agro', 'energy', 'medicine', 'education', 'creative', 'public',
] as const;
export type Interest = (typeof INTERESTS)[number];

export const KINDS = ['excursion', 'job_shadow', 'mentor_talk', 'open_day', 'task', 'internship', 'club', 'consultation'] as const;
export type Kind = (typeof KINDS)[number];

export const STAGES = ['learn', 'try', 'practice', 'work'] as const;
export type Stage = (typeof STAGES)[number];

export type Scope = 'local' | 'out_of_region';
export type Reach = 'place' | 'nearby' | 'district' | 'region' | 'online' | 'other_regions';
export type EvidenceLevel = 'confirmed' | 'public_source' | 'unverified';
export type Goal = 'know' | 'try' | 'talk';
export type When = 'weekday' | 'weekend' | 'any';
// Аудитория кейса: школьники 7–11 классов.
export type Grade = 7 | 8 | 9 | 10 | 11;
export const GRADES: Grade[] = [7, 8, 9, 10, 11];

export interface Bilingual { ru: string; kk: string }

export interface Slot {
  id: string;
  start: string; // ISO со смещением, например 2026-12-20T10:00:00+05:00
  end: string;
  capacity: number;
  where: string;
}

export interface Evidence {
  level: EvidenceLevel;
  source_url?: string;
  source_note: string; // пересказ своими словами
  verified_at: string; // YYYY-MM-DD: когда команда проверила (или, для кандидата, когда запись нашли в источнике)
  verified_by?: string; // код участника команды, например T1. У кандидата (review: pending) пусто: его ещё никто из команды не проверял
  review?: 'pending';   // кандидат: найден в открытом источнике, ждёт проверки командой. Заявку подать нельзя
  source_kind?: 'official' | 'media'; // официальная страница организации/госоргана или публикация СМИ
  confirmed_on?: string; // YYYY-MM-DD, если организация лично подтвердила
  confirmed_by?: string;
}

export interface ContactChannel {
  kind: 'website' | 'form' | 'email' | 'phone';
  value: string;
  basis: 'published_by_org' | 'given_with_permission';
}

export type CostKind = 'free' | 'paid' | 'funded' | 'unknown';

export interface Opportunity {
  id: string;
  kind: Kind;
  stage: Stage;
  scope: Scope;
  geography?: { reach: Reach; kato_code?: string; district_code?: string; lat?: number; lon?: number; coordinate_source?: string };
  title: Bilingual;
  summary: Bilingual;
  locality: Bilingual;         // населённый пункт, где проходит
  region?: string;             // id региона из shared/regions.ts: по нему запись показывается на экране карты
  what_you_do: Bilingual;      // что школьник реально сделает
  contact_channel?: ContactChannel; // официальный канал организации, только если он опубликован ею или передан с разрешением
  cost: { kind: CostKind; note?: Bilingual }; // бесплатно / платно / финансирует кто-то / не знаем
  skills: string[];            // id из shared/skills.ts, до 3
  next_step?: Bilingual;       // конкретный следующий шаг, если отличается от стандартного
  eligibility_note?: Bilingual;
  org: { id: string; name: string; type: 'enterprise' | 'college' | 'gov' | 'ngo' | 'specialist' };
  interests: Interest[];
  grades: Grade[];
  languages: Lang[];
  minor_safe: true;
  group_only: boolean;
  on_request: boolean; // true: слотов нет, организатор назначает время сам
  slots: Slot[];
  evidence: Evidence;
  expires_at: string;
  photo?: Photo;               // только настоящее фото с источником и правом использования; иначе обложка категории
  flags?: SourceFlag[];        // ставит сборка каталога по журналу проверки источников (scripts/sync.ts)
  is_demo?: boolean;
}

// Фото организации или места. Без всех полей сборка не пропустит запись.
export interface Photo {
  file: string;                // файл в public/photos/, webp или jpg, до 120 КБ
  alt: Bilingual;
  source_url: string;          // откуда взято
  attribution: string;         // автор или владелец
  license: 'given_with_permission' | 'org_published_license'; // разрешение организации или явная лицензия на её странице
  no_minors_without_consent: true;
}

// source_changed: страница-источник изменилась после проверки; source_unavailable: источник недоступен;
// check_overdue: команда давно не перепроверяла запись.
export type SourceFlag = 'source_changed' | 'source_unavailable' | 'check_overdue';

export interface SyncSummary {
  sources: number;             // источников в реестре
  auto: number;                // из них с автоматическим способом получения (RSS, API, проверка страницы)
  last_attempt: string | null; // ISO: последняя попытка sync
  last_success: string | null; // ISO: последняя успешная проверка хотя бы одного источника
}

export interface Profile {
  grade: Grade;
  interests: Interest[]; // 1..3
  goal: Goal;
  when: When;
  lang: Lang;
}

export interface Catalog {
  version: string;
  generated_at: string;
  place: { id: string; name: Bilingual; defaultLang: Lang; utcOffset: string; defaultGrade?: Grade; confirmed?: boolean };
  items: Opportunity[];
  sync?: SyncSummary;
  demo?: boolean; // сборка с DEMO_MODE=1: в каталоге есть тестовые записи [ТЕСТ] для показа жюри
}

// --- Заявка ---
export type ReqStatus =
  | 'submitted' | 'seen' | 'confirmed' | 'proposed_other' | 'declined'
  | 'expired' | 'attended' | 'no_show' | 'withdrawn';

export interface PublicRequest {
  code: string;
  opportunity_id: string;
  slot_id: string | null;
  status: ReqStatus;
  org_message: string | null;
  proposed_slot_id: string | null;
  created_at: string;
  updated_at: string;
}

// --- Личный след (хранится только на устройстве) ---
export interface Achievement {
  id: string;
  title: string;             // «указал ученик»
  date?: string;
  skills: string[];
  proof?: string;            // пример, чем подтверждается (ссылка на работу, описание). Есть: «есть пример», нет: «указал ученик»
}
