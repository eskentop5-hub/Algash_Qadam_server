import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { analyzeWithAi, type AiConfig } from './analyzeAi';
import { createLive, type LiveConfig } from './live';
import { cleanInput } from '../shared/analyze';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { newCode } from './codes';
import { createInquiries, inquiryMetrics } from './inquiries';
import { z } from 'zod';
import type { DB } from './db';
import type { OrgMap } from './orgs';
import { canTransition, HOLDS_SEAT, type Actor } from '../shared/requestState';
import { isOpen } from '../shared/matching';
import { INTERESTS, STAGES, type Catalog, type Opportunity, type ReqStatus } from '../shared/types';

export interface AppDeps {
  db: DB;
  getCatalog: () => Catalog;
  getOrgs: () => OrgMap;
  adminKey?: string;
  now?: () => Date;
  notify?: (orgId: string, text: string) => void; // необязательное уведомление организатору
  publicUrl?: string;
  cohorts?: string[];                 // допустимые метки групп теста (env COHORTS); пусто: любые
  metricWindowHours?: number | null;  // окно метрики из config/metric.json
  ai?: AiConfig;                      // ANTHROPIC_API_KEY и модель; без ключа анализ идёт по правилам
  live?: LiveConfig;                  // адреса OpenStreetMap/Wikidata (в тестах подставные)
}

const newSessionId = () => randomBytes(16).toString('base64url');
const CODE_RE = /^(?:[A-HJ-NP-Z]{4}-\d{4}|[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{7})$/;

const sessionBody = z.object({
  grade: z.union([z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(11)]),
  interests: z.array(z.enum(INTERESTS)).min(1).max(3),
  goal: z.enum(['know', 'try', 'talk']),
  when: z.enum(['weekday', 'weekend', 'any']),
  lang: z.enum(['ru', 'kk']),
  cohort: z.string().regex(/^[a-z0-9_-]{1,20}$/).optional(),
});
const requestBody = z.object({
  sessionId: z.string().min(10).max(40),
  opportunityId: z.string().min(3).max(60),
  slotId: z.string().min(2).max(40).nullable().optional(),
});
const orgStatusBody = z.object({
  status: z.enum(['seen', 'confirmed', 'proposed_other', 'declined', 'attended', 'no_show']),
  message: z.string().trim().max(140).optional(),
  proposedSlotId: z.string().min(2).max(40).optional(),
});
export const REPORT_REASONS = ['date_changed', 'cancelled', 'wrong_info', 'link_broken', 'other'] as const;
const reportBody = z.object({
  opportunity_id: z.string().regex(/^[a-z0-9-]{3,60}$/),
  reason: z.enum(REPORT_REASONS),
});

const gapBody = z.object({
  interest: z.enum(INTERESTS),
  stage: z.enum(STAGES),
  scope: z.enum(['local', 'out_of_region']),
});

interface ReqRow {
  code: string; session_id: string; opportunity_id: string; org_id: string; slot_id: string | null;
  status: ReqStatus; org_message: string | null; proposed_slot_id: string | null;
  created_at: string; updated_at: string; confirmed_at: string | null;
}

function weekKey(d: Date): string {
  // неделя вида 2026-W50, нужна только для агрегата сигналов о пробелах
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((+t - +y0) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}

function safeEq(a: string, b: string): boolean {
  const A = Buffer.from(a), B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}

export function createApp(deps: AppDeps) {
  const { db } = deps;
  const now = () => deps.now?.() ?? new Date();
  const app = new Hono();

  // ---------- простой лимит запросов в памяти (IP не записывается на диск) ----------
  const buckets = new Map<string, { n: number; t: number }>();
  const limit = (key: string, max: number, windowMs = 60_000) => {
    const t = Date.now();
    const b = buckets.get(key);
    if (!b || t - b.t > windowMs) { buckets.set(key, { n: 1, t }); return true; }
    b.n += 1;
    return b.n <= max;
  };
  setInterval(() => { const t = Date.now(); for (const [k, b] of buckets) if (t - b.t > 120_000) buckets.delete(k); }, 120_000).unref();
  const ipOf = (c: Context): string => {
    const xf = c.req.header('x-forwarded-for');
    if (process.env.TRUST_PROXY === '1' && xf) return xf.split(',')[0].trim();
    const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
    return env?.incoming?.socket?.remoteAddress ?? 'local';
  };

  app.use('/api/*', async (c, next) => {
    if (!limit(`all:${ipOf(c)}`, 240)) return c.json({ error: 'rate_limited' }, 429);
    c.header('Cache-Control', 'no-store');
    return next();
  });
  // Only small JSON requests are needed by this API. Reject large bodies before parsing.
  app.use('/api/*', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'body_too_large' }, 413) }));
  // API writes use application/json; reject cross-origin form submissions to state-changing routes.
  app.use('/api/*', csrf());
  const strict = (c: Context, name: string, max: number) => limit(`${name}:${ipOf(c)}`, max);
  app.route('/', createLive(db, strict, deps.live, now));
  app.route('/', createInquiries(db, strict, now, (c?: string) => cohortOf(c)));

  // ---------- вспомогательные ----------
  const findOpp = (id: string): Opportunity | undefined => deps.getCatalog().items.find((o) => o.id === id);
  const outdated = (id: string) => !!db.prepare('SELECT outdated FROM flags WHERE opportunity_id=? AND outdated=1').get(id);
  const getReq = (code: string) => db.prepare('SELECT * FROM requests WHERE code=?').get(code) as ReqRow | undefined;
  const pub = (r: ReqRow) => ({
    code: r.code, opportunity_id: r.opportunity_id, slot_id: r.slot_id, status: r.status,
    org_message: r.org_message, proposed_slot_id: r.proposed_slot_id,
    created_at: r.created_at, updated_at: r.updated_at,
  });
  const seatsTaken = (oppId: string, slotId: string) =>
    (db.prepare(`SELECT COUNT(*) n FROM requests WHERE opportunity_id=? AND slot_id=? AND status IN (${HOLDS_SEAT.map(() => '?').join(',')})`)
      .get(oppId, slotId, ...HOLDS_SEAT) as { n: number }).n;

  function setStatus(r: ReqRow, actor: Actor, to: ReqStatus, patch: Partial<ReqRow> = {}): ReqRow | { error: string; http: 409 | 400 } {
    if (!canTransition(actor, r.status, to)) return { error: `transition_not_allowed:${r.status}->${to}`, http: 409 };
    const t = now().toISOString();
    const confirmedAt = to === 'confirmed' && !r.confirmed_at ? t : r.confirmed_at;
    db.prepare(`UPDATE requests SET status=?, org_message=?, proposed_slot_id=?, slot_id=?, updated_at=?, confirmed_at=? WHERE code=?`)
      .run(to, patch.org_message ?? r.org_message, patch.proposed_slot_id ?? r.proposed_slot_id, patch.slot_id ?? r.slot_id, t, confirmedAt, r.code);
    return getReq(r.code)!;
  }

  // Заявки без ответа, у которых слот или срок прошли, становятся «истекло».
  function sweep() {
    const rows = db.prepare(`SELECT * FROM requests WHERE status IN ('submitted','seen','proposed_other')`).all() as unknown as ReqRow[];
    for (const r of rows) {
      const o = findOpp(r.opportunity_id);
      const slot = o?.slots.find((s) => s.id === r.slot_id);
      const dead = !o || new Date(o.expires_at) <= now() || (slot && new Date(slot.end) <= now());
      if (dead) setStatus(r, 'system', 'expired');
    }
  }

  function orgFrom(c: Context): string | null {
    const token = c.req.header('x-org-token');
    const orgs = deps.getOrgs();
    if (!token) return null;
    for (const [id, o] of Object.entries(orgs)) if (safeEq(o.token, token)) return id;
    return null;
  }

  // ---------- публичные ----------
  app.get('/api/health', (c) => c.json({ ok: true, catalog: deps.getCatalog().version, items: deps.getCatalog().items.length }));

  // Какие организации подключены (могут видеть заявки). Остальные записи принимать нельзя: заявка осталась бы без ответа.
  app.get('/api/state', (c) => {
    const flags = db.prepare('SELECT opportunity_id FROM flags WHERE outdated=1').all() as { opportunity_id: string }[];
    return c.json({ connected_orgs: Object.keys(deps.getOrgs()), outdated: flags.map((f) => f.opportunity_id) });
  });

  // Метка группы теста фиксируется при создании сессии и потом не меняется. Если на сервере задан список COHORTS,
  // неизвестные метки превращаются в 'public': случайная опечатка или чужая ссылка не попадёт в тестовую группу.
  const cohortOf = (c?: string) => (!c || c === 'public' ? 'public' : deps.cohorts?.length && !deps.cohorts.includes(c) ? 'public' : c);

  app.post('/api/session', async (c) => {
    if (!strict(c, 'session', 30)) return c.json({ error: 'rate_limited' }, 429);
    const p = sessionBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    const id = newSessionId();
    const b = p.data;
    db.prepare('INSERT INTO sessions(id,created_at,grade,interests,goal,when_pref,lang,cohort) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, now().toISOString(), b.grade, b.interests.join(','), b.goal, b.when, b.lang, cohortOf(b.cohort));
    return c.json({ sessionId: id });
  });

  app.post('/api/request', async (c) => {
    if (!strict(c, 'apply', 12)) return c.json({ error: 'rate_limited' }, 429);
    const p = requestBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    const { sessionId, opportunityId } = p.data;
    const slotId = p.data.slotId ?? null;

    const sess = db.prepare('SELECT * FROM sessions WHERE id=?').get(sessionId) as { grade: number } | undefined;
    if (!sess) return c.json({ error: 'no_session' }, 404);
    const o = findOpp(opportunityId);
    if (!o) return c.json({ error: 'no_opportunity' }, 404);
    if (o.evidence.level === 'unverified') return c.json({ error: 'unverified' }, 409);
    if (!isOpen(o, now()) || outdated(o.id)) return c.json({ error: 'closed' }, 409);
    if (!(o.grades as number[]).includes(sess.grade)) return c.json({ error: 'grade' }, 409);
    if (!deps.getOrgs()[o.org.id]) return c.json({ error: 'org_not_connected' }, 409);

    if (o.on_request) {
      if (slotId) return c.json({ error: 'bad_slot' }, 400);
    } else {
      const s = o.slots.find((x) => x.id === slotId);
      if (!s || new Date(s.end) <= now()) return c.json({ error: 'bad_slot' }, 400);
    }
    const dup = db.prepare(`SELECT code FROM requests WHERE session_id=? AND opportunity_id=? AND status IN ('submitted','seen','proposed_other','confirmed')`)
      .get(sessionId, o.id);
    if (dup) return c.json({ error: 'duplicate', code: (dup as { code: string }).code }, 409);

    let code = newCode();
    while (getReq(code)) code = newCode();
    const t = now().toISOString();
    db.prepare(`INSERT INTO requests(code,session_id,opportunity_id,org_id,slot_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
      .run(code, sessionId, o.id, o.org.id, slotId, 'submitted', t, t);
    try { deps.notify?.(o.org.id, `Новая заявка ${code}: «${o.title.ru}». Откройте панель организатора.`); } catch { /* уведомление не критично */ }
    return c.json({ code });
  });

  app.get('/api/request/:code', (c) => {
    if (!strict(c, 'status', 90)) return c.json({ error: 'rate_limited' }, 429);
    const code = c.req.param('code').toUpperCase();
    if (!CODE_RE.test(code)) return c.json({ error: 'bad_code' }, 400);
    sweep();
    const r = getReq(code);
    if (!r) return c.json({ error: 'not_found' }, 404);
    return c.json(pub(r));
  });

  app.post('/api/request/:code/accept', (c) => {
    if (!strict(c, 'request-action', 20)) return c.json({ error: 'rate_limited' }, 429);
    const r = getReq(c.req.param('code').toUpperCase());
    if (!r) return c.json({ error: 'not_found' }, 404);
    if (r.status !== 'proposed_other') return c.json({ error: 'not_proposed' }, 409);
    if (r.proposed_slot_id) {
      const o = findOpp(r.opportunity_id);
      const s = o?.slots.find((x) => x.id === r.proposed_slot_id);
      if (!o || !s || new Date(s.end) <= now()) return c.json({ error: 'bad_slot' }, 409);
      if (seatsTaken(o.id, s.id) >= s.capacity) return c.json({ error: 'slot_full' }, 409);
      const res = setStatus(r, 'student', 'confirmed', { slot_id: s.id });
      return 'error' in res ? c.json({ error: res.error }, res.http) : c.json(pub(res));
    }
    const res = setStatus(r, 'student', 'confirmed');
    return 'error' in res ? c.json({ error: res.error }, res.http) : c.json(pub(res));
  });

  app.post('/api/request/:code/withdraw', (c) => {
    if (!strict(c, 'request-action', 20)) return c.json({ error: 'rate_limited' }, 429);
    const r = getReq(c.req.param('code').toUpperCase());
    if (!r) return c.json({ error: 'not_found' }, 404);
    const res = setStatus(r, 'student', 'withdrawn');
    return 'error' in res ? c.json({ error: res.error }, res.http) : c.json(pub(res));
  });

  // Анонимный сигнал «здесь предложения нет». Без идентификаторов, только счётчик за неделю.
  // «Сообщить об ошибке или устаревшем сроке». Попадает в очередь команды и НИЧЕГО не меняет в опубликованной записи.
  // Свободного текста нет: школьник не может случайно оставить личные данные.
  app.post('/api/report', async (c) => {
    if (!strict(c, 'report', 10)) return c.json({ error: 'rate_limited' }, 429);
    const p = reportBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    const item = deps.getCatalog().items.find((i) => i.id === p.data.opportunity_id);
    if (!item) return c.json({ error: 'not_found' }, 404);
    // Без id сессии и без IP: только счётчик по паре «возможность, причина». Повтор от того же школьника гасит клиент и лимит запросов.
    db.prepare(`INSERT INTO reports(opportunity_id, reason, n, last_at) VALUES(?,?,1,?)
                ON CONFLICT(opportunity_id, reason) DO UPDATE SET n = n + 1, last_at = excluded.last_at, handled_at = NULL`)
      .run(item.id, p.data.reason, now().toISOString());
    return c.json({ ok: true, queued: true, status: item.evidence.level, verified_at: item.evidence.verified_at });
  });

  // Анализ достижений. В базу ничего не пишется: ни ввод, ни результат. Ответ не кэшируется.
  app.post('/api/analyze', async (c) => {
    if (!strict(c, 'analyze', 12)) return c.json({ error: 'rate_limited' }, 429);
    const body = await c.req.json().catch(() => null) as { input?: unknown; lang?: string } | null;
    const inp = cleanInput(body?.input);
    if (!inp) return c.json({ error: 'bad_input' }, 400);
    const lang = body?.lang === 'kk' ? 'kk' : 'ru';
    const result = await analyzeWithAi(inp, lang, deps.ai ?? {});
    c.header('Cache-Control', 'no-store');
    return c.json(result);
  });

  app.get('/api/admin/reports', (c) => {
    const key = c.req.header('x-admin-key');
    if (!deps.adminKey || !key || !safeEq(key, deps.adminKey)) return c.json({ error: 'unauthorized' }, 401);
    const rows = db.prepare(`SELECT opportunity_id, reason, n, last_at FROM reports WHERE handled_at IS NULL ORDER BY n DESC, last_at DESC`).all();
    return c.json({ open: rows });
  });

  app.post('/api/gap', async (c) => {
    if (!strict(c, 'gap', 20)) return c.json({ error: 'rate_limited' }, 429);
    const p = gapBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    db.prepare(`INSERT INTO gap_signals(week,interest,stage,scope,n) VALUES(?,?,?,?,1)
                ON CONFLICT(week,interest,stage,scope) DO UPDATE SET n=n+1`)
      .run(weekKey(now()), p.data.interest, p.data.stage, p.data.scope);
    return c.json({ ok: true });
  });

  // «Мои данные»: удалить сессию и все её заявки
  app.delete('/api/session/:id', (c) => {
    if (!strict(c, 'delete-session', 10)) return c.json({ error: 'rate_limited' }, 429);
    const r = db.prepare('DELETE FROM sessions WHERE id=?').run(c.req.param('id'));
    return c.json({ deleted: r.changes });
  });

  // ---------- организатор ----------
  app.get('/api/org/requests', (c) => {
    if (!strict(c, 'org', 120)) return c.json({ error: 'rate_limited' }, 429);
    const org = orgFrom(c);
    if (!org) return c.json({ error: 'unauthorized' }, 401);
    sweep();
    const rows = db.prepare(`
      SELECT r.*, s.grade, s.interests FROM requests r JOIN sessions s ON s.id=r.session_id
      WHERE r.org_id=? ORDER BY r.created_at DESC LIMIT 200`).all(org) as unknown as (ReqRow & { grade: number; interests: string })[];
    const items = deps.getCatalog().items.filter((o) => o.org.id === org).map((o) => ({
      id: o.id, title: o.title, slots: o.slots, on_request: o.on_request, outdated: outdated(o.id),
    }));
    return c.json({
      org,
      opportunities: items,
      requests: rows.map((r) => ({ ...pub(r), grade: r.grade, interests: r.interests.split(',') })),
    });
  });

  app.post('/api/org/requests/:code/status', async (c) => {
    if (!strict(c, 'orgwrite', 60)) return c.json({ error: 'rate_limited' }, 429);
    const org = orgFrom(c);
    if (!org) return c.json({ error: 'unauthorized' }, 401);
    const r = getReq(c.req.param('code').toUpperCase());
    if (!r || r.org_id !== org) return c.json({ error: 'not_found' }, 404);
    const p = orgStatusBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: 'bad_input' }, 400);
    const { status, message, proposedSlotId } = p.data;
    const o = findOpp(r.opportunity_id);
    if (!o) return c.json({ error: 'no_opportunity' }, 404);

    if (status === 'confirmed') {
      if (o.on_request) {
        if (!message || message.length < 3) return c.json({ error: 'message_required' }, 400); // когда и где встречаемся
      } else {
        const s = o.slots.find((x) => x.id === r.slot_id);
        if (!s) return c.json({ error: 'bad_slot' }, 400);
        if (seatsTaken(o.id, s.id) >= s.capacity) return c.json({ error: 'slot_full' }, 409);
      }
    }
    if (status === 'proposed_other') {
      if (!message && !proposedSlotId) return c.json({ error: 'message_required' }, 400);
      if (proposedSlotId && !o.slots.some((s) => s.id === proposedSlotId && new Date(s.end) > now())) {
        return c.json({ error: 'bad_slot' }, 400);
      }
    }
    const res = setStatus(r, 'org', status, { org_message: message ?? null, proposed_slot_id: proposedSlotId ?? null });
    return 'error' in res ? c.json({ error: res.error }, res.http) : c.json(pub(res));
  });

  app.post('/api/org/opportunities/:id/outdated', async (c) => {
    const org = orgFrom(c);
    if (!org) return c.json({ error: 'unauthorized' }, 401);
    const o = findOpp(c.req.param('id'));
    if (!o || o.org.id !== org) return c.json({ error: 'not_found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { outdated?: boolean };
    const v = body.outdated === false ? 0 : 1;
    db.prepare(`INSERT INTO flags(opportunity_id,outdated,updated_at) VALUES(?,?,?)
                ON CONFLICT(opportunity_id) DO UPDATE SET outdated=excluded.outdated, updated_at=excluded.updated_at`)
      .run(o.id, v, now().toISOString());
    return c.json({ id: o.id, outdated: !!v });
  });

  // ---------- команда: метрика ----------
  app.get('/api/admin/metrics', (c) => {
    const key = c.req.header('x-admin-key');
    if (!deps.adminKey || !key || !safeEq(key, deps.adminKey)) return c.json({ error: 'unauthorized' }, 401);
    sweep();
    return c.json(computeMetrics(db, c.req.query('cohort') || undefined, deps.metricWindowHours ?? null));
  });

  return app;
}

// Метрика: доля начавших сценарий, у которых в согласованное окно получено подтверждение местного действия от организации.
// «Начал сценарий» = создана сессия (отправлена анкета). Считается СОБЫТИЕ первого подтверждения (requests.confirmed_at),
// а не текущий статус: если подтверждённая заявка позже стала no_show или была отозвана, показатель не меняется.
// Окно (часы от начала сценария до подтверждения) задаёт команда в config/metric.json. Пока там null, окно не применяется.
export function computeMetrics(db: DB, cohort?: string, windowHours: number | null = null) {
  const where = cohort ? 'WHERE s.cohort = ?' : '';
  const args: (string | number)[] = cohort ? [cohort] : [];
  const began = (db.prepare(`SELECT COUNT(*) n FROM sessions s ${where}`).get(...args) as { n: number }).n;
  const applied = (db.prepare(`SELECT COUNT(DISTINCT r.session_id) n FROM requests r JOIN sessions s ON s.id=r.session_id ${where}`).get(...args) as { n: number }).n;
  const win = windowHours != null ? ' AND (julianday(r.confirmed_at) - julianday(s.created_at)) * 24 <= ?' : '';
  const winArgs = windowHours != null ? [windowHours] : [];
  const q = `SELECT COUNT(DISTINCT r.session_id) n FROM requests r JOIN sessions s ON s.id=r.session_id
             ${where ? where + ' AND' : 'WHERE'} r.confirmed_at IS NOT NULL${win}`;
  const confirmed = (db.prepare(q).get(...args, ...winArgs) as { n: number }).n;
  const attendedQ = `SELECT COUNT(DISTINCT r.session_id) n FROM requests r JOIN sessions s ON s.id=r.session_id ${where ? where + ' AND' : 'WHERE'} r.status='attended'`;
  const attended = (db.prepare(attendedQ).get(...args) as { n: number }).n;
  const gaps = db.prepare('SELECT week, interest, stage, scope, n FROM gap_signals ORDER BY n DESC LIMIT 50').all();
  return {
    cohort: cohort ?? 'all',
    began, applied, confirmed, attended,
    ratio: began ? confirmed / began : null,
    text: `${confirmed}/${began}`,
    window_hours: windowHours,
    window: windowHours == null ? 'окно не утверждено, подтверждения считаются без ограничения по времени' : `${windowHours} ч от начала сценария`,
    note: 'confirmed = у школьника есть заявка, которую организатор хотя бы раз подтвердил (событие первого подтверждения). Отправлено, просмотрено и последующие no_show/отзыв не меняют показатель.',
    gap_signals: gaps,
    inquiries: { ...inquiryMetrics(db, cohort), note: 'Обращения к любым организациям с карты и ответы по ссылке. Личность ответившего не проверяется, поэтому в ratio не входит.' },
  };
}
