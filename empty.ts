// Боевая сборка. Часть 1: настоящий каталог проекта (сейчас только кандидаты «ждёт проверки»).
// Часть 2: пустой каталог. В обоих случаях интерфейс честный: ничего не выдумывает и не даёт записаться без проверки.
import { serve } from '@hono/node-server';
import { chromium, type Page } from 'playwright-core';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildServer } from '../../server/server';
import type { Catalog } from '../../shared/types';

const root = resolve(import.meta.dirname, '../..');
const tmp = '/tmp/fs-empty';
rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
let failed = 0;
const ok = (c: boolean, n: string) => { console.log(`${c ? '✓' : '✗'} ${n}`); if (!c) failed++; };
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });

async function start(distDir: string) {
  const { app } = buildServer({ root, dbFile: resolve(tmp, `${Date.now()}.db`), orgsFile: resolve(tmp, 'none.json'), distDir, catalogFile: resolve(distDir, 'catalog.json') });
  const server = serve({ fetch: app.fetch, port: 0 });
  await new Promise((r) => server.once('listening', r));
  return { server, base: `http://localhost:${(server.address() as { port: number }).port}` };
}
async function intake(p: Page, base: string) {
  await p.goto(`${base}/app#/start`); await p.waitForSelector("h1");
  // место: г. Кызылорда из КАТО, как после экрана выбора места
  await p.evaluate(() => { const st = JSON.parse(localStorage.getItem('fs:v1') || '{}'); st.place = { name: 'г.Кызылорда', nameByLang: { ru: 'г.Кызылорда', kk: 'Қызылорда қ.' }, region: 'kyzylorda', regionCode: '430000000', districtCode: '431000000', katoCode: '431010000', lat: 44.8528, lon: 65.5092, source: 'kato' }; localStorage.setItem('fs:v1', JSON.stringify(st)); });
  await p.reload(); await p.waitForSelector('h1');
  await p.click('a[href="#/intake"]');
  await p.getByRole('button', { name: /Технологии/ }).click();
  await p.locator('button[type=submit]').click();
  await p.waitForSelector('.banner');
}

// ---- 1. настоящий каталог из боевой сборки ----
const real = JSON.parse(readFileSync(resolve(root, 'dist/catalog.json'), 'utf-8')) as Catalog;
{
  const { server, base } = await start(resolve(root, 'dist'));
  const p = await (await b.newContext({ viewport: { width: 360, height: 740 }, locale: 'ru-RU' })).newPage();
  await intake(p, base);
  const text = (await p.locator('main').textContent()) ?? '';
  ok(!/\[ТЕСТ\]|TEST-DATA/.test(text), 'в боевой сборке нет тестовых записей');
  const pend = real.items.filter((o) => o.evidence.review === 'pending').length;
  const reviewed = real.items.length - pend;
  if (reviewed === 0) ok(text.includes('Проверенных командой вариантов пока нет'), 'нет проверенных записей: так и сказано');
  if (pend) {
    ok((await p.locator('.card.is-pending').count()) >= 1, `кандидаты показаны с пометкой «ждёт проверки» (в каталоге ${pend})`);
    ok(text.includes('Ждёт проверки командой') && text.includes('Записаться нельзя'), 'на кандидатах нет обещания записи');
    await p.screenshot({ path: resolve(root, 'docs/screens/00-real-catalog-list.png'), fullPage: true });
    await p.locator('.card.is-pending h3 a').first().click();
    await p.waitForSelector('.evidence');
    ok((await p.getByRole('button', { name: 'Записаться' }).count()) === 0, 'на карточке кандидата нет кнопки заявки');
    ok((await p.locator('.evidence a[href^="https://"]').count()) >= 1, 'на карточке кандидата есть ссылка на источник');
    await p.goto(`${base}/app#/stats`); await p.waitForSelector('.stats-total');
    const st = (await p.locator('main').textContent()) ?? '';
    ok(st.includes(`Актуальных записей: ${real.items.length}`) || real.items.some((o) => new Date(o.expires_at) < new Date()), '«В цифрах» считает записи каталога');
    ok((await p.locator('.stats-table').count()) >= (await p.locator('section.chart').count()), 'у каждого графика есть таблица с теми же числами');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '«В цифрах»: нет горизонтальной прокрутки на 360');
    await p.screenshot({ path: resolve(root, 'docs/screens/00-real-catalog-stats.png'), fullPage: true });
  }
  const csp = (await fetch(base)).headers.get('content-security-policy');
  ok(!!csp && csp.includes("default-src 'self'"), 'заголовок CSP отдаётся');
  const enc = await fetch(`${base}/assets/${(await (await fetch(`${base}/app/`)).text()).match(/assets\/(app-[^"]+\.js)/)![1]}`, { headers: { 'accept-encoding': 'br' } });
  ok(enc.headers.get('content-encoding') === 'br', 'JS отдаётся заранее сжатым brotli');
  (server as unknown as { close: () => void }).close();
}

// ---- 2. пустой каталог ----
{
  const dist = resolve(tmp, 'dist-empty');
  cpSync(resolve(root, 'dist'), dist, { recursive: true });
  writeFileSync(resolve(dist, 'catalog.json'), JSON.stringify({ ...real, items: [] }));
  for (const ext of ['.br', '.gz']) rmSync(resolve(dist, `catalog.json${ext}`), { force: true });
  const { server, base } = await start(dist);
  const p = await (await b.newContext({ viewport: { width: 360, height: 740 }, locale: 'ru-RU' })).newPage();
  await intake(p, base);
  const text = (await p.locator('main').textContent()) ?? '';
  ok(text.includes('Проверенных командой вариантов пока нет'), 'пустой каталог: понятное пустое состояние');
  ok(text.includes('Подтверждённых возможностей пока нет'), 'пустой каталог: честное сообщение, что подтверждённых возможностей нет');
  ok((await p.locator('.card').count()) === 0, 'пустой каталог: никаких выдуманных карточек');
  await p.screenshot({ path: resolve(root, 'docs/screens/00-empty-catalog.png') });
  await p.goto(`${base}/app#/stats`); await p.waitForSelector('main h1');
  ok(((await p.locator('main').textContent()) ?? '').includes('Данных пока недостаточно'), 'пустой каталог: «В цифрах» честно пишет, что данных недостаточно');
  ok((await p.locator('.bars').count()) === 0, 'пустой каталог: никаких нулевых графиков');
  const h = await (await fetch(`${base}/api/health`)).json();
  ok(h.ok === true && h.items === 0, 'сервер здоров, каталог пуст');
  (server as unknown as { close: () => void }).close();
}
await b.close();
process.exit(failed ? 1 : 0);
