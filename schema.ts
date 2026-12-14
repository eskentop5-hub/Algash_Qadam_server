// Схема и проверка каталога. Используется ТОЛЬКО на сервере и в скриптах (в браузер не попадает).
import { z } from 'zod';
import { INTERESTS, KINDS, STAGES } from './types';
import { SKILL_IDS } from './skills';

const bi = z.object({ ru: z.string().min(2).max(160), kk: z.string().min(2).max(160) });
const biLong = z.object({ ru: z.string().min(2).max(400), kk: z.string().min(2).max(400) });
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'формат YYYY-MM-DD');
const isoOffset = z.string().regex(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\+|-)\d{2}:\d{2}$/,
  'формат 2026-12-20T10:00:00+05:00 (со смещением часового пояса)',
);

const slot = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  start: isoOffset,
  end: isoOffset,
  capacity: z.number().int().min(1).max(500),
  where: z.string().min(3).max(160),
}).refine((s) => new Date(s.end) > new Date(s.start), 'конец слота раньше начала');

const evidence = z.object({
  level: z.enum(['confirmed', 'public_source', 'unverified']),
  source_url: z.string().url().startsWith('https://').optional(),
  source_note: z.string().min(10).max(300),
  verified_at: ymd,
  verified_by: z.string().regex(/^T\d{1,2}$/, 'код участника вида T1').optional(),
  review: z.literal('pending').optional(),
  source_kind: z.enum(['official', 'media']).optional(),
  confirmed_on: ymd.optional(),
  confirmed_by: z.string().regex(/^T\d{1,2}$/).optional(),
});

// Только официальный канал организации. Личные телефоны сотрудников без разрешения сюда не вносим.
const contactChannel = z.object({
  kind: z.enum(['website', 'form', 'email', 'phone']),
  value: z.string().min(5).max(160),
  basis: z.enum(['published_by_org', 'given_with_permission']),
}).superRefine((c, ctx) => {
  const bad = (m: string) => ctx.addIssue({ code: 'custom', message: m, path: ['value'] });
  if ((c.kind === 'website' || c.kind === 'form') && !/^https:\/\/[^\s]+$/.test(c.value)) bad('для website/form нужна ссылка https://');
  if (c.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.value)) bad('неверный email');
  if (c.kind === 'phone' && !/^\+?[0-9 ()-]{7,20}$/.test(c.value)) bad('неверный телефон');
});

const photo = z.object({
  file: z.string().regex(/^[a-z0-9-]{2,60}\.(webp|jpg|jpeg)$/, 'файл в public/photos/: латиница, .webp или .jpg'),
  alt: bi,
  source_url: z.string().url().startsWith('https://'),
  attribution: z.string().min(2).max(160),
  license: z.enum(['given_with_permission', 'org_published_license']),
  no_minors_without_consent: z.literal(true, { message: 'на фото не должно быть несовершеннолетних без разрешения' }),
});

export const opportunitySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{3,60}$/),
  kind: z.enum(KINDS),
  stage: z.enum(STAGES),
  scope: z.enum(['local', 'out_of_region']),
  geography: z.object({
    reach: z.enum(['place', 'nearby', 'district', 'region', 'online', 'other_regions']),
    kato_code: z.string().regex(/^\d{9}$/).optional(),
    district_code: z.string().regex(/^\d{9}$/).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
    coordinate_source: z.string().min(2).max(120).optional(),
  }).optional(),
  title: bi,
  summary: biLong,
  locality: bi,
  region: z.string().regex(/^[a-z_]{2,20}$/).optional(),
  what_you_do: biLong,
  contact_channel: contactChannel.optional(),
  cost: z.object({ kind: z.enum(['free', 'paid', 'funded', 'unknown']), note: bi.optional() }),
  skills: z.array(z.string().refine((id) => SKILL_IDS.includes(id), 'неизвестный навык: см. shared/skills.ts')).max(3),
  next_step: bi.optional(),
  eligibility_note: bi.optional(),
  org: z.object({
    id: z.string().regex(/^[a-z0-9-]{2,40}$/),
    name: z.string().min(2).max(120),
    type: z.enum(['enterprise', 'college', 'gov', 'ngo', 'specialist']),
  }),
  interests: z.array(z.enum(INTERESTS)).min(1).max(3),
  grades: z.array(z.union([z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(11)])).min(1),
  languages: z.array(z.enum(['ru', 'kk'])).min(1),
  minor_safe: z.literal(true, { message: 'minor_safe должен быть true: показываем школьникам только безопасные форматы' }),
  group_only: z.boolean(),
  on_request: z.boolean(),
  slots: z.array(slot),
  evidence,
  expires_at: isoOffset,
  photo: photo.optional(),
  is_demo: z.boolean().optional(),
}).superRefine((o, ctx) => {
  const add = (message: string, path: (string | number)[] = []) =>
    ctx.addIssue({ code: 'custom', message, path });

  if (!o.on_request && o.slots.length === 0) add('нужен хотя бы один слот или on_request: true', ['slots']);
  if (new Set(o.slots.map((s) => s.id)).size !== o.slots.length) add('id слотов должны быть уникальны', ['slots']);
  if (o.kind === 'mentor_talk' && !o.group_only) add('разговор со специалистом только групповой: group_only: true', ['group_only']);
  if (o.evidence.level === 'public_source' && !o.evidence.source_url) add('для public_source нужна ссылка source_url', ['evidence', 'source_url']);
  if (o.evidence.level === 'unverified' && !o.evidence.source_url) add('укажите source_url, даже если не проверено', ['evidence', 'source_url']);
  if (o.evidence.level === 'confirmed' && (!o.evidence.confirmed_on || !o.evidence.confirmed_by)) {
    add('для confirmed нужны confirmed_on и confirmed_by (кто из команды говорил с организацией и когда)', ['evidence']);
  }
  if (o.geography && ((o.geography.lat == null) !== (o.geography.lon == null))) add('для географической точки нужны обе координаты', ['geography']);
  if (o.geography?.reach === 'nearby' && (o.geography.lat == null || !o.geography.coordinate_source)) add('для варианта рядом нужны координаты и их источник', ['geography']);
  if (o.geography?.reach === 'place' && !o.geography.kato_code) add('для варианта в населённом пункте нужен код КАТО', ['geography', 'kato_code']);
  if (o.slots.length) {
    const last = Math.max(...o.slots.map((s) => +new Date(s.end)));
    if (+new Date(o.expires_at) < last) add('expires_at раньше конца последнего слота', ['expires_at']);
  }
  if (new Date(o.evidence.verified_at) > new Date()) add('verified_at в будущем', ['evidence', 'verified_at']);
  if (o.evidence.review === 'pending') {
    if (o.evidence.level !== 'unverified') add('кандидат (review: pending) может иметь только level: unverified', ['evidence', 'level']);
    if (o.evidence.verified_by) add('у кандидата нет verified_by: его ещё не проверял участник команды', ['evidence', 'verified_by']);
  } else if (!o.evidence.verified_by) add('нужен verified_by: кто из команды проверил запись (T1, T2…)', ['evidence', 'verified_by']);
});

export type OpportunityInput = z.infer<typeof opportunitySchema>;

export const placeSchema = z.object({
  id: z.string(),
  name: z.object({ ru: z.string(), kk: z.string() }),
  defaultLang: z.enum(['ru', 'kk']),
  utcOffset: z.string(),
  defaultGrade: z.union([z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(11)]).optional(),
  confirmed: z.boolean().optional(),
});
