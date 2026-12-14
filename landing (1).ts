// Главная `/`: презентация на официальной статистике (stats.json), без 3D, адаптивность, доступность, вход в приложение.
import { serve } from '@hono/node-server';
import { chromium, type Page } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { buildServer } from '../../server/server';

const root = resolve(import.meta.dirname, '../..');
const { app } = buildServer({ root, dbFile: '/tmp/fs-landing.db', orgsFile: '/tmp/none.json' });
const s = serve({ fetch: app.fetch, port: 0 });
await new Promise((r) => s.once('listening', r));
const base = `http://localhost:${(s.address() as { port: number }).port}`;
const stats = JSON.parse(readFileSync(resolve(root, 'data/stats/kz.json'), 'utf-8'));

let failed = 0;
const ok = (c: boolean, n: string) => { console.log(`${c ? '✓' : '✗'} ${n}`); if (!c) failed++; };
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf-8');
async function a11y(p: Page, label: string) {
  await p.evaluate(axeSrc);
  const res = await p.evaluate(async () => {
    // @ts-expect-error axe подключён выше
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return r.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id} (${v.nodes.length}): ${v.nodes[0].target.join(' ')}`);
  });
  ok(res.length === 0, `доступность (axe): ${label}${res.length ? ' ' + JSON.stringify(res) : ''}`);
}
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors: string[] = [];
const open = async (o: { w: number; h: number; mobile?: boolean; reduce?: boolean }) => {
  const ctx = await b.newContext({ viewport: { width: o.w, height: o.h }, isMobile: o.mobile, hasTouch: o.mobile, deviceScaleFactor: 1, locale: 'ru-RU', reducedMotion: o.reduce ? 'reduce' : 'no-preference' });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(base + '/', { waitUntil: 'load' });
  await p.waitForSelector('#s3-bars .bars-row');
  return p;
};
const shot = (p: Page, n: string, full = true) => p.screenshot({ path: resolve(root, `docs/screens/${n}.png`), fullPage: full });

// 1. Числа из официальной статистики, а не из вёрстки
let p = await open({ w: 1280, h: 800 });
const wr = stats.datasets.wage_region.values;
ok((await p.locator('#s3-bars .bars-row').count()) === Object.keys(wr).length, `полосы зарплат по всем регионам (${Object.keys(wr).length})`);
ok(((await p.locator('#s3-claim').textContent()) ?? '').includes('605 243'), 'в выводе есть зарплата Астаны из stats.json');
ok(((await p.locator('#median').textContent()) ?? '').includes('332 259'), 'медиана из stats.json');
ok((await p.locator('#s4-body li').count()) === Object.keys(stats.datasets.migration_region.values).length, 'миграция: только регионы, для которых есть число');
ok((await p.locator('#s3-src a[href*="stat.gov.kz"]').count()) === 1 && /следующая публикация/.test((await p.locator('#s3-src').textContent()) ?? ''), 'под графиком источник, дата и следующая публикация');
ok(/не всех школьников/.test((await p.locator('#s2').textContent()) ?? ''), '57,4% с источником и оговоркой');
ok((await p.locator('#s3-list li').count()) > 0 && (await p.locator('#s5-list li').count()) > 0, 'у графиков есть текстовая альтернатива');
ok(await p.locator('canvas, [id=stage], .r3d-on').count() === 0, 'на главной нет 3D, canvas и WebGL');
ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'нет горизонтальной прокрутки на 1280');
await shot(p, 'landing-desktop');
await a11y(p, 'главная (1280)');
await p.locator('[data-lang="kk"]').click();
ok(((await p.locator('h1').textContent()) ?? '').includes('Алдымен деректер'), 'переключение на казахский работает');
ok(((await p.locator('#s4-body').textContent()) ?? '').includes('Түркістан'), 'названия регионов на казахском');
await a11y(p, 'главная, казахский');
await p.locator('[data-lang="ru"]').click();
await p.getByRole('link', { name: 'Выбрать населённый пункт' }).first().click();
await p.waitForURL(/\/app#\/place$/);
await p.waitForSelector('#region');
ok(true, 'кнопка ведёт к выбору населённого пункта в /app');
await p.context().close();

// 2. Мобильный 360
p = await open({ w: 360, h: 740, mobile: true });
await p.waitForTimeout(800);
ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'нет горизонтальной прокрутки на 360');
const h = await p.getByRole('link', { name: 'Выбрать населённый пункт' }).first().boundingBox();
ok(!!h && h.height >= 48 && h.width >= 300, `главная кнопка крупная на мобильном (${Math.round(h?.width ?? 0)}×${Math.round(h?.height ?? 0)})`);
await shot(p, 'landing-mobile');
await a11y(p, 'главная (360)');
await p.context().close();

// 3. Меньше анимации
p = await open({ w: 1280, h: 800, reduce: true });
ok(await p.locator('.slide.rv').count() === 0, 'reduced motion: анимация появления не включается');
await p.context().close();

// 4. Без JavaScript первый экран и кнопка остаются
const nj = await b.newContext({ javaScriptEnabled: false, viewport: { width: 360, height: 740 } });
const njp = await nj.newPage();
await njp.goto(base + '/');
ok(((await njp.locator('h1').textContent()) ?? '').includes('Сначала факты') && (await njp.locator('a[href="/app#/place"]').count()) > 0, 'без JavaScript виден первый экран и кнопка');
await nj.close();

// 5. Маршруты
const r1 = await fetch(`${base}/app`); const r2 = await fetch(`${base}/app/x`); const r3 = await fetch(`${base}/zzz`);
ok((await r1.text()).includes('id="app"') && (await r2.text()).includes('id="app"'), '/app и /app/* отдают приложение');
ok((await r3.text()).includes('id="s3-bars"'), 'прочие адреса отдают главную');
const st = await fetch(`${base}/stats.json`); ok(st.ok && (await st.json()).datasets.wage_region != null, '/stats.json отдаётся');
ok(errors.length === 0, `нет ошибок в консоли ${errors.length ? JSON.stringify(errors) : ''}`);
await b.close(); s.close();
console.log(failed ? `\nПровалено проверок: ${failed}` : '\nВсе проверки главной пройдены');
process.exit(failed ? 1 : 0);
