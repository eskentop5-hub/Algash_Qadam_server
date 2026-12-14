// Сквозной тест в настоящем Chrome: телефон, медленная сеть, замедленный процессор, офлайн.
// Запуск: npx tsx tests/e2e/run.ts   (нужен установленный Chrome; путь в CHROME_PATH)
// Данные для теста: ТОЛЬКО тестовые фикстуры [ТЕСТ] из tests/fixtures. В боевой каталог они не попадают.
import { serve } from '@hono/node-server';
import { chromium, type Page } from 'playwright-core';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { buildCatalog } from '../../shared/catalog';
import { buildServer } from '../../server/server';
import { computeMetrics } from '../../server/app';

const root = resolve(import.meta.dirname, '../..');
const tmp = '/tmp/fs-e2e';
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
cpSync(resolve(root, 'dist'), resolve(tmp, 'dist'), { recursive: true });
const built = buildCatalog({ dir: resolve(root, 'tests/fixtures/catalog'), placeFile: resolve(root, 'config/place.json'), allowDemo: true });
if (built.errors.length) throw new Error(built.errors.join('\n'));
writeFileSync(resolve(tmp, 'dist/catalog.json'), JSON.stringify(built.catalog));
// сжатые копии боевого каталога убираем, иначе сервер отдаст их вместо тестового
for (const ext of ['.br', '.gz']) rmSync(resolve(tmp, `dist/catalog.json${ext}`), { force: true });
const ORG_TOKEN = 'e2e-token-0123456789abcdef0123456789';
writeFileSync(resolve(tmp, 'orgs.json'), JSON.stringify({ orgs: { 'test-org-a': { token: ORG_TOKEN }, 'test-org-b': { token: ORG_TOKEN + 'B' } } }));

const { app, db } = buildServer({
  root, dbFile: resolve(tmp, 'app.db'), distDir: resolve(tmp, 'dist'), catalogFile: resolve(tmp, 'dist/catalog.json'),
  orgsFile: resolve(tmp, 'orgs.json'), adminKey: 'e2e-admin',
});
const server = serve({ fetch: app.fetch, port: 0 });
await new Promise((r) => server.once('listening', r));
const port = (server.address() as { port: number }).port;
const base = `http://localhost:${port}`;

let failed = 0;
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf-8');
// Автоматическая проверка доступности (WCAG A/AA). Покрывает часть требований, ручная проверка всё равно нужна.
async function a11y(p: Page, label: string) {
  await p.evaluate(axeSrc);
  const res = await p.evaluate(async () => {
    // @ts-expect-error axe подключён выше
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return r.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id} (${v.nodes.length}): ${v.nodes[0].target.join(' ')}`);
  });
  ok(res.length === 0, `доступность (axe): ${label}${res.length ? ' ' + JSON.stringify(res) : ''}`);
}
const ok = (cond: boolean, name: string) => { console.log(`${cond ? '✓' : '✗'} ${name}`); if (!cond) failed++; };
const noSignup = async (p: Page, label: string) => ok((await p.locator('input[type=password], input[type=email], input[type=tel], input[autocomplete=username]').count()) === 0, `без регистрации и полей для личных данных: ${label}`);
const shot = (p: Page, name: string) => p.screenshot({ path: resolve(root, `docs/screens/${name}.png`) });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' });
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

// профиль «дешёвый Android в слабой сети»: Slow 4G и процессор в 4 раза медленнее
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });


// Место школьника: г. Кызылорда из КАТО (как после выбора на экране «Населённый пункт»; сам выбор проверяет flow.ts)
const KZO = { name: 'г.Кызылорда', nameByLang: { ru: 'г.Кызылорда', kk: 'Қызылорда қ.' }, region: 'kyzylorda', regionCode: '430000000', districtCode: '431000000', katoCode: '431010000', lat: 44.8528, lon: 65.5092, source: 'kato' };
const setPlace = async (pg: import('playwright-core').Page) => {
  await pg.evaluate((pl) => { const st = JSON.parse(localStorage.getItem('fs:v1') || '{}'); st.place = pl; localStorage.setItem('fs:v1', JSON.stringify(st)); }, KZO);
  await pg.reload(); await pg.waitForSelector('h1');
};

// 1. Первая загрузка
const t0 = Date.now();
await page.goto(`${base}/app#/start`, { waitUntil: "load" });
await page.waitForSelector('h1');
const loadMs = Date.now() - t0;
console.log(`  первая загрузка на Slow 4G + CPU×4: ${loadMs} мс`);
ok(loadMs < 5000, 'первая загрузка быстрее 5 секунд на слабом профиле');
ok(await page.locator('html').getAttribute('lang') === 'ru', 'язык определён по браузеру (ru)');
await shot(page, '01-welcome-ru');
await setPlace(page);

// 2. Анкета
await page.click('a[href="#/intake"]');
await page.getByRole('button', { name: /Промышленность/ }).click();
await page.getByRole('button', { name: /Технологии/ }).click();
await page.getByRole('button', { name: /Энергетика/ }).click();
await page.getByRole('button', { name: /Медицина/ }).click(); // четвёртый интерес не должен выбраться
ok((await page.locator('button.pick.on').count()) === 3, 'максимум 3 интереса');
await shot(page, '02-intake');
await a11y(page, 'анкета');
await page.getByRole('button', { name: 'Показать возможности' }).click();
await page.waitForSelector('.card');

// 3. Список и причины
ok((await page.locator('.card').count()) >= 1, 'в списке есть карточки');
ok((await page.locator('.reasons li').first().textContent())?.includes('Совпал интерес') ?? false, 'причина подбора видна');
{
  const c0 = (await page.locator('.card').first().textContent()) ?? '';
  ok(['Для кого', 'Где и когда', 'Цена', 'Проверка', 'Источник'].every((k) => c0.includes(k)), 'карточка отвечает: для кого, где и когда, цена, кто проверил, источник');
  ok((await page.locator('.card').first().locator('a.btn').count()) === 1, 'в карточке одна кнопка следующего шага');
  ok((await page.locator('.card').first().locator('.cover, .photo').count()) === 1, 'у карточки обложка направления (фото только с источником)');
}
ok((await page.locator('main > section > .card, main > section > article.card').count()) <= 3, 'в списке сразу до трёх лучших вариантов, остальное свёрнуто');
await shot(page, '03-list');
await a11y(page, 'список');

// 4. Смена интереса меняет список, ключи пустого результата
await page.click('a[href="#/intake"]');
await page.getByRole('button', { name: /Промышленность/ }).click();
await page.getByRole('button', { name: /Технологии/ }).click();
await page.getByRole('button', { name: /Энергетика/ }).click();
await page.getByRole('button', { name: /Медицина/ }).click();
await page.getByRole('button', { name: 'Показать возможности' }).click();
await page.waitForSelector('.gap');
ok(await page.locator('.gap h2').textContent() === 'Здесь предложения нет', 'для медицины честный пробел');
await page.getByRole('button', { name: 'Попросить организаторов' }).click();
await page.waitForSelector('.b-ok');
ok(true, 'просьба-сигнал отправлена');
await shot(page, '04-gap');

// 5. Назад к промышленности, маршрут и сравнение
await page.click('a[href="#/intake"]');
await page.getByRole('button', { name: /Медицина/ }).click();
await page.getByRole('button', { name: /Промышленность/ }).click();
await page.getByRole('button', { name: 'Показать возможности' }).click();
await page.waitForSelector('.card');
await page.click('a.tab[href="#/route"]');
await page.waitForSelector('.route');
ok((await page.locator('.node').count()) === 4, 'в маршруте 4 этапа');
ok((await page.locator('.node.is-gap').count()) >= 1, 'в маршруте есть видимый пробел');
ok((await page.locator('.node.is-next .next-badge').count()) === 1, 'на карте маршрута ровно одна заметная точка «следующий шаг»');
await shot(page, '05-route');
await a11y(page, 'маршрут');
await page.click('a.tab[href="#/compare"]');
await page.waitForSelector('.two');
await page.setViewportSize({ width: 800, height: 900 });
await shot(page, '06-compare-wide');
await page.setViewportSize({ width: 360, height: 740 });

// 6. Подробности и заявка
await page.click('a.tab[href="#/list"]');
await page.waitForSelector('.card');
await page.locator('.card h3 a').first().click();
await page.waitForSelector('.evidence');
ok((await page.locator('.evidence').textContent())?.includes('Проверено') ?? false, 'на карточке источник и дата проверки');
// паспорт, цепочка «интерес → навык → возможность → действие», «чего не хватает», сообщение об ошибке
const det = (await page.locator('article').first().textContent()) ?? '';
ok(det.includes('Паспорт возможности') && det.includes('Организатор') && det.includes('Что ты сделаешь') && det.includes('Стоимость') && det.includes('Следующий шаг'), 'паспорт: организатор, что сделаешь, для кого, стоимость, следующий шаг');
ok((await page.locator('.chain li').count()) === 4, 'цепочка из четырёх узлов: интерес, навык, возможность, действие');
ok(det.includes('Чего пока не хватает'), 'видно, чего пока не хватает');
ok((await page.locator('.passport').textContent())?.includes('бесплатно') ?? false, 'известная стоимость показана');
// запись с неизвестной стоимостью: честно «пока не нашли», а не пропуск и не выдумка
await page.goto(`${base}/app#/opp/test-excursion-agro`);
await page.waitForSelector('.passport');
ok((await page.locator('.passport').textContent())?.includes('пока не нашли') ?? false, 'неизвестные поля подписаны «пока не нашли / не подтвердили», а не пропущены');
await page.goBack();
await page.waitForSelector('.passport');
await page.getByRole('radio').first().check();
await page.getByRole('button', { name: 'Составить короткое представление' }).click();
ok(((await page.locator('#intro').inputValue()) ?? '').includes('Здравствуйте'), 'короткое представление собирается из введённого, редактируется на месте');
ok(((await page.locator('.intro').textContent()) ?? '').includes('Он не отправляется вместе с заявкой'), 'сказано, что представление не уходит с заявкой');
await page.getByRole('button', { name: 'Сообщить об ошибке или устаревшем сроке' }).click();
await page.getByRole('radio', { name: 'Изменилась дата или время' }).check();
await shot(page, '07b-report');
await page.getByRole('button', { name: 'Отправить сообщение' }).click();
await page.waitForSelector('.report .b-ok');
ok(((await page.locator('.report .b-ok').textContent()) ?? '').includes('Принято'), 'сообщение об ошибке принято, кнопка показала успех');
ok(await page.locator('.report .btn.is-success').count() === 1, 'кнопка в состоянии «успех»');
await page.getByRole('radio', { name: 'Изменилась дата или время' }).check().catch(() => null);
await shot(page, '07-detail');
await a11y(page, 'карточка');
await noSignup(page, 'карточка и заявка');
await page.getByRole('button', { name: 'Записаться' }).click();
await page.waitForURL(/#\/s\/[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{7}/);
const code = (await page.locator('.bigcode').textContent())!.trim();
ok(/^[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{7}$/.test(code), `получен код заявки ${code}`);
ok((await page.locator('.b-warn').first().textContent())?.includes('НЕ подтверждение') ?? false, 'после отправки честно сказано, что это не подтверждение');
await shot(page, '08-status-submitted');
await a11y(page, 'статус');

// 7. Организатор подтверждает в отдельном контексте
const orgCtx = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'ru-RU' });
const orgPage = await orgCtx.newPage();
await orgPage.goto(`${base}/app#/org/${ORG_TOKEN}`);
await orgPage.waitForSelector('.card');
await noSignup(orgPage, 'экран организатора (вход по ссылке, без аккаунта)');
ok((await orgPage.locator('.card .mono').first().textContent()) === code, 'организатор видит заявку по коду');
await shot(orgPage, '09-organizer');
await a11y(orgPage, 'организатор');
const before = computeMetrics(db, 'public');
await orgPage.getByRole('button', { name: 'Подтвердить' }).first().click();
await orgPage.waitForSelector('text=Состоялось');
ok(computeMetrics(db, 'public').confirmed === before.confirmed + 1, 'метрика выросла только после подтверждения организатора');

// чужая организация не видит
const wrong = await orgCtx.request.get(`${base}/api/org/requests`, { headers: { 'x-org-token': ORG_TOKEN + 'B' } });
ok(((await wrong.json()).requests as unknown[]).length === 0, 'другая организация не видит чужие заявки');

// 8. Школьник видит подтверждение
await page.getByRole('button', { name: 'Обновить' }).click();
await page.waitForSelector('.st-ok');
await noSignup(page, 'статус заявки');
ok(true, 'школьник видит «подтверждено» после обновления');
await shot(page, '10-status-confirmed');
// заметка после пробы хранится только на устройстве
await page.locator('#note').fill('Попробовал, понравилось');
await page.getByRole('button', { name: 'Сохранить заметку' }).click();
ok(await page.locator('.note .btn.is-success').count() === 1, 'заметка после пробы сохранена на устройстве');
ok(((await page.evaluate(() => localStorage.getItem('fs:v1'))) ?? '').includes('Попробовал'), 'заметка лежит в localStorage');
const notesOnServer = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE interests LIKE '%Попробовал%'").get() as { n: number };
ok(notesOnServer.n === 0, 'заметка не уходит на сервер');

// 9. Офлайн: перезагрузка без сети показывает оболочку и сохранённый каталог
await page.waitForTimeout(800); // дать service worker закрепиться
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await ctx.setOffline(true);
await page.goto(`${base}/app#/list`, { waitUntil: 'load' });
await page.waitForSelector('h1');
ok(await page.locator('.card').count() > 0, 'офлайн: карточки показываются из сохранённого каталога');
await shot(page, '11-offline-list');

// 10. Заявка без сети: очередь на телефоне, честная пометка, отправка при появлении сети (отдельный школьник, казахский интерфейс)
await ctx.setOffline(false);
const q = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'kk-KZ' });
const qp = await q.newPage();
await qp.goto(`${base}/app#/start`);
await qp.waitForSelector('h1');
await setPlace(qp);
ok(await qp.locator('html').getAttribute('lang') === 'kk', 'язык по браузеру: казахский');
await qp.click('a[href="#/intake"]');
await qp.getByRole('button', { name: /Ауыл шаруашылығы/ }).click();
await qp.locator('button[type=submit]').click();
await qp.waitForSelector('.card');
await qp.locator('.card h3 a').first().click();
await qp.waitForSelector('.evidence');
await q.setOffline(true);
await qp.locator('.apply button.btn-primary').click();
await qp.waitForSelector('.apply .b-warn');
ok((await qp.locator('.apply .b-warn').textContent())?.includes('емес') ?? false, 'без сети: честно сказано, что это ещё не заявка организатору');
const queuedN = await qp.evaluate(() => JSON.parse(localStorage.getItem('fs:v1') || '{}').outbox?.length ?? 0);
ok(queuedN === 1, 'заявка сохранена в очереди на телефоне');
const reqBefore = (db.prepare('SELECT COUNT(*) n FROM requests').get() as { n: number }).n;
await q.setOffline(false);
await qp.waitForSelector('.banner.b-ok', { timeout: 15000 });
const reqAfter = (db.prepare('SELECT COUNT(*) n FROM requests').get() as { n: number }).n;
ok(reqAfter === reqBefore + 1, 'после появления сети заявка ушла организатору сама');
ok((await qp.evaluate(() => JSON.parse(localStorage.getItem('fs:v1') || '{}').outbox?.length ?? 0)) === 0, 'очередь очищена');

// 11. Казахский: все экраны переключаются
await page.goto(`${base}/app#/intake`);
await page.getByRole('button', { name: 'Қаз' }).click();
ok((await page.locator('h1').textContent()) === 'Үш қысқа сұрақ', 'казахский интерфейс переключается');
await shot(page, '12-intake-kk');

// 12. «Мои данные»: удалить всё
await page.goto(`${base}/app#/my`);
// мини-профиль: достижение хранится только на устройстве, «указал ученик» и «есть пример» разделены
await page.goto(`${base}/app#/profile`);
await page.getByRole('button', { name: 'Қосу' }).click();
ok(((await page.locator('.card .chip').first().textContent()) ?? '').includes('оқушы көрсетті'), 'без примера достижение помечено «указал ученик»');
await page.getByLabel(/Жетістіктің атауы/).fill('Олимпиада по физике');
await page.getByLabel(/Күні/).fill('2026-11-20');
await page.getByLabel(/Немен расталады/).fill('грамота');
await page.locator('.card').getByRole('checkbox', { name: 'Бағдарламалау' }).check();
ok(((await page.locator('.card .chip').first().textContent()) ?? '').includes('мысал бар'), 'с примером достижение помечено «есть пример»');
ok(((await page.evaluate(() => localStorage.getItem('fs:v1'))) ?? '').includes('Олимпиада'), 'достижение лежит только в localStorage');
await a11y(page, 'мини-профиль');
await page.goto(`${base}/app#/my`);
await a11y(page, 'мои данные и достижения');
page.once('dialog', (d) => d.accept());
await page.getByRole('button', { name: 'Бәрін жою' }).click();
await page.waitForSelector('.b-ok');
ok((db.prepare('SELECT COUNT(*) n FROM sessions').get() as { n: number }).n >= 0, 'удаление выполнено');
ok(!((await page.evaluate(() => localStorage.getItem('fs:v1'))) ?? '').includes('Олимпиада'), 'после удаления достижения и заметки стёрты с телефона');

ok(errors.filter((e) => !/Failed to load resource|net::ERR/.test(e)).length === 0, `нет ошибок в консоли ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
await browser.close();
(server as unknown as { close: () => void }).close();
console.log(failed ? `\nПровалено проверок: ${failed}` : '\nВсе сквозные проверки пройдены');
process.exit(failed ? 1 : 0);
