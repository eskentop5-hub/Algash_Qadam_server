import { beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { buildCatalog } from '../shared/catalog';
import { openDb } from '../server/db';
import { createApp, computeMetrics } from '../server/app';

let NOW = new Date('2026-12-14T09:00:00+05:00');
const { catalog } = buildCatalog({
  dir: resolve(__dirname, 'fixtures/catalog'), placeFile: resolve(__dirname, '../config/place.json'),
  allowDemo: true, now: NOW,
});
const TOKEN_A = 'a'.repeat(30);
const TOKEN_B = 'b'.repeat(30);

function setup(orgs = { 'test-org-a': { token: TOKEN_A }, 'test-org-b': { token: TOKEN_B } }) {
  const db = openDb(':memory:');
  const app = createApp({ db, getCatalog: () => catalog, getOrgs: () => orgs, adminKey: 'secret-admin', now: () => NOW });
  const post = (url: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const get = (url: string, headers: Record<string, string> = {}) => app.request(url, { headers });
  const session = async (over: Record<string, unknown> = {}) =>
    (await (await post('/api/session', { grade: 11, interests: ['industry'], goal: 'know', when: 'any', lang: 'ru', cohort: 'test1', ...over })).json()).sessionId as string;
  return { db, app, post, get, session };
}

describe('API заявок', () => {
  beforeEach(() => { NOW = new Date('2026-12-14T09:00:00+05:00'); });

  it('сквозной путь: заявка → просмотрено → подтверждено → состоялось, метрика считает только подтверждённые', async () => {
    const { db, post, get, session } = setup();
    const sid = await session();
    const sid2 = await session(); // второй школьник начал, но не подал
    expect(sid2).toBeTruthy();

    const r = await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' });
    expect(r.status).toBe(200);
    const { code } = await r.json();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{7}$/);

    expect((await (await get(`/api/request/${code}`)).json()).status).toBe('submitted');
    expect(computeMetrics(db, 'test1').text).toBe('0/2'); // отправлено не считается

    const H = { 'x-org-token': TOKEN_A };
    const list = await (await get('/api/org/requests', H)).json();
    expect(list.requests).toHaveLength(1);
    expect(list.requests[0].grade).toBe(11);

    expect((await post(`/api/org/requests/${code}/status`, { status: 'seen' }, H)).status).toBe(200);
    expect(computeMetrics(db, 'test1').text).toBe('0/2'); // просмотрено не считается

    expect((await post(`/api/org/requests/${code}/status`, { status: 'confirmed' }, H)).status).toBe(200);
    const m = computeMetrics(db, 'test1');
    expect(m.text).toBe('1/2');
    expect(m.ratio).toBe(0.5);

    expect((await post(`/api/org/requests/${code}/status`, { status: 'attended' }, H)).status).toBe(200);
    expect(computeMetrics(db, 'test1').attended).toBe(1);
  });

  it('организатор чужой организации не видит и не меняет заявку', async () => {
    const { post, get, session } = setup();
    const sid = await session();
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json();
    const other = { 'x-org-token': TOKEN_B };
    expect((await (await get('/api/org/requests', other)).json()).requests).toHaveLength(0);
    expect((await post(`/api/org/requests/${code}/status`, { status: 'confirmed' }, other)).status).toBe(404);
    expect((await get('/api/org/requests')).status).toBe(401);
    expect((await get('/api/org/requests', { 'x-org-token': 'x'.repeat(30) })).status).toBe(401);
  });

  it('школьник не может подтвердить сам, а чужие статусы нельзя пропустить', async () => {
    const { post, session } = setup();
    const sid = await session();
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json();
    expect((await post(`/api/request/${code}/accept`)).status).toBe(409);
    const H = { 'x-org-token': TOKEN_A };
    expect((await post(`/api/org/requests/${code}/status`, { status: 'attended' }, H)).status).toBe(409); // нельзя перескочить
  });

  it('защищает API от формового CSRF и слишком больших тел', async () => {
    const { app } = setup();
    const forged = await app.request('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      body: 'grade=11',
    });
    expect(forged.status).toBe(403);

    const huge = await app.request('/api/session', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ padding: 'x'.repeat(17 * 1024) }),
    });
    expect(huge.status).toBe(413);
  });

  it('ограничивает перебор кодов для действий с заявкой', async () => {
    const { post } = setup();
    for (let i = 0; i < 20; i++) expect((await post(`/api/request/AAAAAA-AAAAAAA/withdraw`)).status).toBe(404);
    expect((await post('/api/request/AAAAAA-AAAAAAA/withdraw')).status).toBe(429);
  });

  it('вместимость слота: третий не помещается', async () => {
    const { post, session } = setup();
    const H = { 'x-org-token': TOKEN_A };
    const codes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const sid = await session();
      codes.push((await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json()).code);
    }
    expect((await post(`/api/org/requests/${codes[0]}/status`, { status: 'confirmed' }, H)).status).toBe(200);
    expect((await post(`/api/org/requests/${codes[1]}/status`, { status: 'confirmed' }, H)).status).toBe(200);
    const third = await post(`/api/org/requests/${codes[2]}/status`, { status: 'confirmed' }, H);
    expect(third.status).toBe(409);
    expect((await third.json()).error).toBe('slot_full');
  });

  it('другое время: школьник принимает, тогда считается подтверждённым', async () => {
    const { db, post, get, session } = setup();
    const sid = await session();
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json();
    const H = { 'x-org-token': TOKEN_A };
    expect((await post(`/api/org/requests/${code}/status`, { status: 'proposed_other', proposedSlotId: 's2', message: 'Давайте в среду' }, H)).status).toBe(200);
    expect(computeMetrics(db, 'test1').confirmed).toBe(0);
    const acc = await post(`/api/request/${code}/accept`);
    expect(acc.status).toBe(200);
    const s = await (await get(`/api/request/${code}`)).json();
    expect(s.status).toBe('confirmed');
    expect(s.slot_id).toBe('s2');
    expect(computeMetrics(db, 'test1').confirmed).toBe(1);
  });

  it('для записи «по запросу» подтверждение требует сообщение (когда и где)', async () => {
    const { post, session } = setup();
    const sid = await session({ lang: 'kk', interests: ['agro'] });
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-excursion-agro' })).json();
    const H = { 'x-org-token': TOKEN_B };
    expect((await post(`/api/org/requests/${code}/status`, { status: 'confirmed' }, H)).status).toBe(400);
    expect((await post(`/api/org/requests/${code}/status`, { status: 'confirmed', message: 'Пятница 15:00, у проходной' }, H)).status).toBe(200);
  });

  it('запреты: не проверено, просрочено, не тот класс, организация не подключена, дубль, устарело', async () => {
    const { post, session } = setup({ 'test-org-a': { token: TOKEN_A } } as never);
    const sid = await session();
    expect((await post('/api/request', { sessionId: sid, opportunityId: 'test-unverified-tech' })).status).toBe(409);
    expect((await post('/api/request', { sessionId: sid, opportunityId: 'test-expired', slotId: 'old' })).status).toBe(409);
    // org-b не подключена
    const sid2 = await session({ lang: 'kk', interests: ['agro'] });
    const nc = await post('/api/request', { sessionId: sid2, opportunityId: 'test-excursion-agro' });
    expect(nc.status).toBe(409);
    expect((await nc.json()).error).toBe('org_not_connected');
    // 9 класс не подходит
    const sid9 = await session({ grade: 9 });
    expect((await post('/api/request', { sessionId: sid9, opportunityId: 'test-open-day-industry', slotId: 's1' })).status).toBe(409);
    // дубль
    expect((await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).status).toBe(200);
    expect((await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's2' })).status).toBe(409);
    // устарело по метке организатора
    const sid3 = await session();
    await post('/api/org/opportunities/test-open-day-industry/outdated', { outdated: true }, { 'x-org-token': TOKEN_A });
    expect((await post('/api/request', { sessionId: sid3, opportunityId: 'test-open-day-industry', slotId: 's2' })).status).toBe(409);
  });

  it('заявка без ответа истекает после слота', async () => {
    const { post, get, session } = setup();
    const sid = await session();
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json();
    NOW = new Date('2026-12-21T09:00:00+05:00');
    expect((await (await get(`/api/request/${code}`)).json()).status).toBe('expired');
  });

  it('удаление «моих данных» убирает сессию и заявки', async () => {
    const { db, app, post, session } = setup();
    const sid = await session();
    await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' });
    const res = await app.request(`/api/session/${sid}`, { method: 'DELETE', headers: { 'content-type': 'application/json' } });
    expect((await res.json()).deleted).toBe(1);
    expect((db.prepare('SELECT COUNT(*) n FROM requests').get() as { n: number }).n).toBe(0);
  });

  it('сигнал о пробеле и защита админ-метрики', async () => {
    const { post, get } = setup();
    expect((await post('/api/gap', { interest: 'tech', stage: 'work', scope: 'local' })).status).toBe(200);
    expect((await get('/api/admin/metrics')).status).toBe(401);
    const m = await (await get('/api/admin/metrics', { 'x-admin-key': 'secret-admin' })).json();
    expect(m.gap_signals[0].n).toBe(1);
  });

  it('плохой ввод отклоняется', async () => {
    const { post } = setup();
    expect((await post('/api/session', { grade: 5 })).status).toBe(400);
    expect((await post('/api/session', { grade: 10, interests: ['a'], goal: 'know', when: 'any', lang: 'ru' })).status).toBe(400);
  });

  it('сообщение об ошибке: счётчик без id сессии, запись не меняется, нужен ключ администратора', async () => {
    const { db, post, get, session } = setup();
    await session();
    const before = JSON.stringify(catalog.items.find((i) => i.id === 'test-open-day-industry'));
    const r = await post('/api/report', { opportunity_id: 'test-open-day-industry', reason: 'date_changed', session_id: 'должен-игнорироваться' });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.queued).toBe(true);
    expect(j.verified_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await post('/api/report', { opportunity_id: 'test-open-day-industry', reason: 'date_changed' });
    expect(JSON.stringify(catalog.items.find((i) => i.id === 'test-open-day-industry'))).toBe(before);
    expect((await post('/api/report', { opportunity_id: 'nope-nope', reason: 'other' })).status).toBe(404);
    expect((await post('/api/report', { opportunity_id: 'test-open-day-industry', reason: 'free text' })).status).toBe(400);
    expect((await get('/api/admin/reports')).status).toBe(401);
    const adm = await (await get('/api/admin/reports', { 'x-admin-key': 'secret-admin' })).json();
    expect(adm.open[0]).toMatchObject({ opportunity_id: 'test-open-day-industry', reason: 'date_changed', n: 2 });
    // в таблице нет никакой связи со школьником
    const cols = (db.prepare("SELECT name FROM pragma_table_info('reports')").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(['opportunity_id', 'reason', 'n', 'last_at', 'handled_at']);
  });

  it('метрика считает событие первого подтверждения: последующий no_show или отзыв её не меняют', async () => {
    const { db, post, session } = setup();
    const sid = await session();
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json();
    const H = { 'x-org-token': TOKEN_A };
    await post(`/api/org/requests/${code}/status`, { status: 'confirmed' }, H);
    expect(computeMetrics(db, 'test1').confirmed).toBe(1);
    await post(`/api/request/${code}/withdraw`);
    expect(computeMetrics(db, 'test1').text).toBe('1/1'); // отзыв после подтверждения показатель не меняет
    expect(computeMetrics(db, 'test1').window).toContain('не утверждено');
  });

  it('окно метрики: подтверждение после окна не считается', async () => {
    const { db, post, session } = setup();
    const sid = await session();
    const { code } = await (await post('/api/request', { sessionId: sid, opportunityId: 'test-open-day-industry', slotId: 's1' })).json();
    NOW = new Date(NOW.getTime() + 5 * 3600_000); // организатор отвечает через 5 часов
    await post(`/api/org/requests/${code}/status`, { status: 'confirmed' }, { 'x-org-token': TOKEN_A });
    expect(computeMetrics(db, 'test1', 24).confirmed).toBe(1);
    expect(computeMetrics(db, 'test1', 2).confirmed).toBe(0);
  });

  it('метка группы: неизвестная заменяется на public, если задан список COHORTS', async () => {
    const db = openDb(':memory:');
    const app = createApp({ db, getCatalog: () => catalog, getOrgs: () => ({}), now: () => NOW, cohorts: ['test1'] });
    const mk = (cohort: string) => app.request('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grade: 11, interests: ['industry'], goal: 'know', when: 'any', lang: 'ru', cohort }) });
    await mk('test1'); await mk('typo9');
    const rows = db.prepare('SELECT cohort FROM sessions ORDER BY created_at, rowid').all() as { cohort: string }[];
    expect(rows.map((r) => r.cohort)).toEqual(['test1', 'public']);
  });
});
