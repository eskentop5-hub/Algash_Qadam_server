// Ответ организации без регистрации.
// Школьник нажимает «Добавить ссылку для ответа» у любой организации на карте: сервер создаёт код обращения (для школьника)
// и ссылку для ответа (для организации). Ссылка уходит в готовом сообщении, которое школьник или взрослый отправляет сам.
// Организация отвечает по ссылке одним из 4 вариантов, школьник видит ответ по коду в «Ответах организаций».
// Это НЕ чат: обратной переписки нет, в ответе запрещены ссылки, телефоны и почта (школьник видит официальные контакты
// организации из открытых данных). Ссылку может открыть любой, кому её переслали, поэтому ответ помечается как непроверенный
// и не входит в главную метрику (там только подтверждения подключённых организаций).
import { createHash, randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { DB } from './db';
import { newCode, NEW_CODE_RE } from './codes';
import { DIRECTIONS } from '../shared/directions';
import { REGIONS } from '../shared/regions';

export const REPLY_KINDS = ['yes', 'call', 'no', 'later'] as const;
const KEEP_DAYS = 90;
const TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

// В ответе нельзя ссылки, почту и номера телефонов: только официальные контакты из открытых данных, без личного канала с подростком.
export function forbiddenInReply(text: string): boolean {
  const t = text.toLowerCase();
  if (/https?:|www\.|t\.me|wa\.me|\b[a-z0-9-]+\.(kz|ru|com|org|net|me|io|рф|қаз)\b/i.test(t)) return true;
  if (/@/.test(t)) return true;
  const digits = t.replace(/[^\d]/g, '');
  return /\d[\d\s()+\-.]{5,}\d/.test(t) && digits.length >= 7;
}

const createBody = z.object({
  orgName: z.string().trim().min(2).max(120),
  orgRef: z.string().regex(/^(node|way|relation)\/\d{1,15}$/),
  region: z.string().refine((r) => REGIONS.some((x) => x.id === r && !x.excluded)),
  direction: z.string().refine((d) => DIRECTIONS.some((x) => x.id === d)),
  grade: z.union([z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(11)]).optional(),
  lang: z.enum(['ru', 'kk']),
  cohort: z.string().regex(/^[a-z0-9_-]{1,20}$/).optional(),
});
const replyBody = z.object({
  kind: z.enum(REPLY_KINDS),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  text: z.string().trim().max(200).optional(),
});

interface Row {
  code: string; reply_hash: string; org_name: string; org_ref: string; region: string; direction: string; grade: number | null; lang: string;
  cohort: string; created_at: string; reply_kind: string | null; reply_date: string | null; reply_time: string | null; reply_text: string | null;
  replied_at: string | null; first_replied_at: string | null;
}
const view = (r: Row) => ({
  code: r.code, org_name: r.org_name, org_ref: r.org_ref, direction: r.direction, grade: r.grade, lang: r.lang, created_at: r.created_at,
  reply: r.reply_kind ? { kind: r.reply_kind, date: r.reply_date, time: r.reply_time, text: r.reply_text, at: r.replied_at } : null,
});

export function createInquiries(db: DB, limit: (c: Context, name: string, max: number) => boolean, now: () => Date, cohortOf: (c?: string) => string) {
  const app = new Hono();
  const sweep = () => db.prepare(`DELETE FROM inquiries WHERE julianday(?) - julianday(created_at) > ?`).run(now().toISOString(), KEEP_DAYS);

  app.post('/api/inquiries', async (c) => {
    if (!limit(c, 'inquiry', 10)) return c.json({ error: 'rate_limited' }, 429);
    const p = createBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    sweep();
    const b = p.data;
    let code = newCode();
    while (db.prepare('SELECT 1 FROM inquiries WHERE code=?').get(code)) code = newCode();
    const token = randomBytes(18).toString('base64url'); // 144 бита, 24 символа
    db.prepare(`INSERT INTO inquiries(code,reply_hash,org_name,org_ref,region,direction,grade,lang,cohort,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(code, hash(token), b.orgName, b.orgRef, b.region, b.direction, b.grade ?? null, b.lang, cohortOf(b.cohort), now().toISOString());
    return c.json({ code, token });
  });

  // Школьник: статус по коду
  app.get('/api/inquiries/:code', (c) => {
    if (!limit(c, 'inquiry-status', 90)) return c.json({ error: 'rate_limited' }, 429);
    const code = c.req.param('code').toUpperCase();
    if (!NEW_CODE_RE.test(code)) return c.json({ error: 'bad_code' }, 400);
    const r = db.prepare('SELECT * FROM inquiries WHERE code=?').get(code) as unknown as Row | undefined;
    return r ? c.json(view(r)) : c.json({ error: 'not_found' }, 404);
  });
  // Школьник удаляет обращение (кнопка «Удалить мои данные» или «Убрать из списка»)
  app.delete('/api/inquiries/:code', (c) => {
    if (!limit(c, 'inquiry-action', 30)) return c.json({ error: 'rate_limited' }, 429);
    const code = c.req.param('code').toUpperCase();
    if (!NEW_CODE_RE.test(code)) return c.json({ error: 'bad_code' }, 400);
    return c.json({ deleted: Number(db.prepare('DELETE FROM inquiries WHERE code=?').run(code).changes) });
  });

  // Организация: открыть обращение по ссылке и ответить
  const byToken = (t: string) => (TOKEN_RE.test(t) ? (db.prepare('SELECT * FROM inquiries WHERE reply_hash=?').get(hash(t)) as unknown as Row | undefined) : undefined);
  app.get('/api/reply/:token', (c) => {
    if (!limit(c, 'reply', 60)) return c.json({ error: 'rate_limited' }, 429);
    const r = byToken(c.req.param('token'));
    if (!r) return c.json({ error: 'not_found' }, 404);
    const { code: _code, ...rest } = view(r); // код школьника организации не нужен
    return c.json(rest);
  });
  app.post('/api/reply/:token', async (c) => {
    if (!limit(c, 'reply', 20)) return c.json({ error: 'rate_limited' }, 429);
    const r = byToken(c.req.param('token'));
    if (!r) return c.json({ error: 'not_found' }, 404);
    const p = replyBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    const b = p.data;
    if (b.text && forbiddenInReply(b.text)) return c.json({ error: 'contacts_in_text' }, 400);
    if (b.kind === 'yes') {
      if (!b.date) return c.json({ error: 'date_required' }, 400);
      const d = new Date(`${b.date}T00:00:00+05:00`).getTime();
      const today = new Date(now().toISOString().slice(0, 10) + 'T00:00:00+05:00').getTime() - 86_400_000;
      if (!Number.isFinite(d) || d < today || d > today + 200 * 86_400_000) return c.json({ error: 'bad_date' }, 400);
    }
    const t = now().toISOString();
    db.prepare(`UPDATE inquiries SET reply_kind=?, reply_date=?, reply_time=?, reply_text=?, replied_at=?, first_replied_at=COALESCE(first_replied_at, ?) WHERE code=?`)
      .run(b.kind, b.kind === 'yes' ? b.date! : null, b.kind === 'yes' ? (b.time ?? null) : null, b.text || null, t, t, r.code);
    const { code: _code, ...rest } = view(db.prepare('SELECT * FROM inquiries WHERE code=?').get(r.code) as unknown as Row);
    return c.json(rest);
  });
  return app;
}

// Для метрики команды: сколько обращений отправлено и сколько получили ответ (ответ по ссылке не проверяет личность организации).
export function inquiryMetrics(db: DB, cohort?: string) {
  const w = cohort ? 'WHERE cohort = ?' : '';
  const a = cohort ? [cohort] : [];
  const one = (q: string) => (db.prepare(q).get(...a) as { n: number }).n;
  return {
    sent: one(`SELECT COUNT(*) n FROM inquiries ${w}`),
    replied: one(`SELECT COUNT(*) n FROM inquiries ${w ? w + ' AND' : 'WHERE'} first_replied_at IS NOT NULL`),
    yes: one(`SELECT COUNT(*) n FROM inquiries ${w ? w + ' AND' : 'WHERE'} reply_kind = 'yes'`),
  };
}
