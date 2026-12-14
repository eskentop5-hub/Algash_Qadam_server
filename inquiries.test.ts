// Ответ организации по ссылке без регистрации: школьник видит ответ по коду, переписки нет, личных контактов в ответе нет.
import { describe, expect, it } from 'vitest';
import { openDb } from '../server/db';
import { createApp, computeMetrics } from '../server/app';
import { forbiddenInReply } from '../server/inquiries';
import type { Catalog } from '../shared/types';

const NOW = new Date('2026-12-14T09:00:00+05:00');
const catalog: Catalog = { version: 't', generated_at: NOW.toISOString(), items: [], place: { id: 'kyzylorda', name: { ru: 'x', kk: 'x' }, defaultLang: 'ru', utcOffset: '+05:00' } };
function setup() {
  const db = openDb(':memory:');
  const app = createApp({ db, getCatalog: () => catalog, getOrgs: () => ({}), adminKey: 'k', now: () => NOW });
  const send = (url: string, method: string, body?: unknown) => app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { db, app, send };
}
const inquiry = { orgName: '[ТЕСТ] Колледж', orgRef: 'node/123', region: 'kyzylorda', direction: 'it', grade: 8, lang: 'ru', cohort: 'test1' };

describe('ответ организации по ссылке', () => {
  it('школьник создаёт обращение, организация отвечает «да» с датой, школьник видит ответ по коду', async () => {
    const { send, db } = setup();
    const r = await send('/api/inquiries', 'POST', inquiry);
    expect(r.status).toBe(200);
    const { code, token } = await r.json() as { code: string; token: string };
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{7}$/);
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    // в базе хранится только хэш ссылки
    expect(JSON.stringify(db.prepare('SELECT * FROM inquiries').all())).not.toContain(token);

    const org = await (await send(`/api/reply/${token}`, 'GET')).json() as Record<string, unknown>;
    expect(org).toMatchObject({ org_name: '[ТЕСТ] Колледж', direction: 'it', grade: 8, reply: null });
    expect(org.code).toBeUndefined(); // код школьника организации не показываем

    const before = await (await send(`/api/inquiries/${code}`, 'GET')).json() as { reply: unknown };
    expect(before.reply).toBeNull();
    const rep = await send(`/api/reply/${token}`, 'POST', { kind: 'yes', date: '2026-12-19', time: '15:00', text: 'Вход с главного крыльца, приходите с учителем' });
    expect(rep.status).toBe(200);
    const after = await (await send(`/api/inquiries/${code}`, 'GET')).json() as { reply: { kind: string; date: string; time: string; text: string } };
    expect(after.reply).toMatchObject({ kind: 'yes', date: '2026-12-19', time: '15:00' });

    const m = computeMetrics(db, 'test1');
    expect(m.inquiries).toMatchObject({ sent: 1, replied: 1, yes: 1 });
    expect(m.ratio).toBeNull(); // ответы по ссылке не входят в главную метрику
  });

  it('в ответе нельзя ссылки, почту и телефоны; «да» без даты и дата в прошлом отклоняются', async () => {
    const { send } = setup();
    const { token } = await (await send('/api/inquiries', 'POST', inquiry)).json() as { token: string };
    for (const text of ['пишите в whatsapp +7 701 123 45 67', 'наш сайт https://x.kz', 'почта a@b.kz', 'подробнее college.kz', 'тг t.me/abc'])
      expect((await send(`/api/reply/${token}`, 'POST', { kind: 'call', text })).status).toBe(400);
    expect((await send(`/api/reply/${token}`, 'POST', { kind: 'yes' })).status).toBe(400);
    expect((await send(`/api/reply/${token}`, 'POST', { kind: 'yes', date: '2026-11-01' })).status).toBe(400);
    expect((await send(`/api/reply/${token}`, 'POST', { kind: 'no', text: 'Сейчас набора нет, напишите в марте 2027' })).status).toBe(200);
  });

  it('проверка ввода: чужая ссылка, неизвестный код, Астана, неизвестное направление', async () => {
    const { send } = setup();
    expect((await send('/api/reply/' + 'x'.repeat(24), 'GET')).status).toBe(404);
    expect((await send('/api/reply/short', 'GET')).status).toBe(404);
    expect((await send('/api/inquiries/AAAAAA-AAAAAAA', 'GET')).status).toBe(404);
    expect((await send('/api/inquiries', 'POST', { ...inquiry, region: 'astana' })).status).toBe(400);
    expect((await send('/api/inquiries', 'POST', { ...inquiry, direction: 'nope' })).status).toBe(400);
    expect((await send('/api/inquiries', 'POST', { ...inquiry, orgRef: 'javascript:1' })).status).toBe(400);
  });

  it('школьник может удалить обращение', async () => {
    const { send } = setup();
    const { code, token } = await (await send('/api/inquiries', 'POST', inquiry)).json() as { code: string; token: string };
    expect(await (await send(`/api/inquiries/${code}`, 'DELETE')).json()).toEqual({ deleted: 1 });
    expect((await send(`/api/reply/${token}`, 'GET')).status).toBe(404);
  });

  it('фильтр контактов не трогает обычные даты и числа', () => {
    expect(forbiddenInReply('Приходите 19.12 в 15:00, группа до 10 человек, кабинет 204')).toBe(false);
    expect(forbiddenInReply('8 777 123 45 67')).toBe(true);
  });
});
