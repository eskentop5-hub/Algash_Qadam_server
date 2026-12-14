// Демо для жюри: сборка npm run build:demo + сервер DEMO_MODE=1. Полный путь на тестовой организации [ТЕСТ]:
// анкета → карточка → заявка → организатор подтверждает по публичной тестовой ссылке → школьник видит «подтверждено».
import { serve } from '@hono/node-server';
import { chromium } from 'playwright-core';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const cat = JSON.parse(readFileSync(resolve(root, 'dist/catalog.json'), 'utf-8'));
if (!cat.demo) { console.log('dist собран без DEMO_MODE: запустите npm run build:demo. Пропускаю.'); process.exit(0); }
process.env.DEMO_MODE = '1';
process.env.DEMO_ORG_TOKEN = 'demo-jury-juz40-test-org-2026';
const { buildServer } = await import('../../server/server');
for (const f of ['/tmp/fs-demo.db', '/tmp/fs-demo.db-wal', '/tmp/fs-demo.db-shm']) rmSync(f, { force: true });
const { app } = buildServer({ root, dbFile: '/tmp/fs-demo.db', orgsFile: '/tmp/none.json' });
const srv = serve({ fetch: app.fetch, port: 0 });
await new Promise((r) => srv.once('listening', r));
const base = `http://localhost:${(srv.address() as { port: number }).port}`;
let failed = 0;
const ok = (c: boolean, n: string) => { console.log(`${c ? '✓' : '✗'} ${n}`); if (!c) failed++; };
const shot = (p: import('playwright-core').Page, n: string) => p.screenshot({ path: resolve(root, `docs/screens/${n}.png`), fullPage: true });

const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, locale: 'ru-RU' });
const p = await ctx.newPage();
const errors: string[] = [];
p.on('pageerror', (e) => errors.push(String(e)));
// место: г. Кызылорда из КАТО (как если бы школьник выбрал его на первом шаге)
await p.goto(`${base}/app#/start`);
await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('fs:v1') || '{}'); s.place = { name: 'г.Кызылорда', nameByLang: { ru: 'г.Кызылорда', kk: 'Қызылорда қ.' }, region: 'kyzylorda', regionCode: '430000000', districtCode: '431000000', katoCode: '431010000', lat: 44.8528, lon: 65.5092, source: 'kato' }; localStorage.setItem('fs:v1', JSON.stringify(s)); });
await p.reload();
await p.goto(`${base}/app#/start`);
await p.waitForSelector('h1');
ok(((await p.locator('body').textContent()) ?? '').includes('Демо для жюри'), 'виден баннер демо-режима');
await p.click('a[href="#/intake"]');
await p.getByRole('button', { name: /Технологии/ }).click();
await p.getByRole('button', { name: 'Показать возможности' }).click();
await p.waitForSelector('.card');
const demoCard = p.locator('.card', { hasText: '[ТЕСТ] Экскурсия в IT-отдел' }).first();
ok(await demoCard.count() === 1, 'тестовая возможность видна в подборе с пометкой [ТЕСТ]');
await shot(p, 'demo-1-list');
await demoCard.locator('h3 a').click();
await p.waitForSelector('.evidence');
const radio = p.getByRole('radio').first();
if (await radio.count()) await radio.check();
await p.getByRole('button', { name: 'Записаться' }).click();
await p.waitForURL(/#\/s\//);
const code = (await p.locator('.bigcode').textContent())!.trim();
ok(code.length > 6, `заявка отправлена, код ${code}`);
await shot(p, 'demo-2-submitted');

const op = await (await b.newContext({ viewport: { width: 360, height: 760 }, locale: 'ru-RU' })).newPage();
await op.goto(`${base}/app#/org/${process.env.DEMO_ORG_TOKEN}`);
await op.waitForSelector('.card');
ok((await op.locator('.card .mono').first().textContent()) === code, 'тестовый организатор видит заявку по коду');
await shot(op, 'demo-3-organizer');
await op.getByRole('button', { name: 'Подтвердить' }).first().click();
await op.waitForSelector('text=Состоялось');
await p.getByRole('button', { name: 'Обновить' }).click();
await p.waitForSelector('.st-ok');
ok(true, 'школьник видит «подтверждено» после ответа организатора');
await shot(p, 'demo-4-confirmed');
const real = await fetch(`${base}/api/org/requests`, { headers: { 'x-org-token': 'x'.repeat(30) } });
ok(((await real.json()).requests as unknown[] ?? []).length === 0, 'чужой токен не видит заявки');
ok(errors.length === 0, `нет ошибок на странице ${errors.length ? JSON.stringify(errors) : ''}`);
await b.close(); srv.close();
console.log(failed ? `\nПровалено проверок: ${failed}` : '\nДемо-путь для жюри пройден');
process.exit(failed ? 1 : 0);
