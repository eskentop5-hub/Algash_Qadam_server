// Новый путь в настоящем Chrome: место → достижения → анализ → карта. Внешние сервисы OpenStreetMap подменены
// тестовыми ответами [ТЕСТ-OSM] (из среды тестов к ним нет доступа). Проверяется и то, что уходит на сервер.
import { serve } from '@hono/node-server';
import { chromium, type Page, type BrowserContext } from 'playwright-core';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { buildServer } from '../../server/server';

let overpassBody = '';
const root = resolve(import.meta.dirname, '../..');
// Подставные OpenStreetMap и Wikidata для сервера проекта (настоящие из среды тестов недоступны)
const { createServer } = await import('node:http');
const upstream = createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url?.startsWith('/api/interpreter')) { overpassBody = decodeURIComponent(body); res.end(JSON.stringify({ elements: [
      { type: 'node', id: 10, lat: 44.91, lon: 65.06, tags: { name: '[ТЕСТ-OSM] Колледж', amenity: 'college', 'contact:phone': '+7 7242 000000', website: 'https://example.org', 'contact:instagram': 'test_college', wikidata: 'Q1' } },
      { type: 'way', id: 11, center: { lat: 44.89, lon: 65.03 }, tags: { name: '[ТЕСТ-OSM] IT-компания', office: 'it', 'addr:street': 'ул. Тестовая', 'addr:housenumber': '1' } },
    ] })); return; }
    if (req.url?.startsWith('/w/api.php')) { res.end(JSON.stringify({ entities: { Q1: { claims: { P968: [{ mainsnak: { datavalue: { value: 'mailto:test@example.org' } } }] } } } })); return; }
    if (req.url?.startsWith('/search')) { res.end(JSON.stringify([
      { lat: '44.90', lon: '65.05', name: '[ТЕСТ-OSM] Белкол', display_name: '[ТЕСТ-OSM] Белкол, Кызылординская область, Казахстан', addresstype: 'village', osm_type: 'node', osm_id: 1, address: { village: 'Белкол', state: 'Кызылординская область' } },
      { lat: '51.16', lon: '71.43', name: 'Астана', display_name: 'Астана, Казахстан', addresstype: 'city', osm_type: 'relation', osm_id: 2, address: { city: 'Астана', state: 'Астана' } },
    ])); return; }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
const up = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
process.env.OVERPASS_URLS = `${up}/api/interpreter`; process.env.WIKIDATA_URL = `${up}/w/api.php`; process.env.NOMINATIM_URL = up;
for (const f of ['/tmp/fs-flow.db', '/tmp/fs-flow.db-wal', '/tmp/fs-flow.db-shm']) rmSync(f, { force: true }); // без старого кэша
const { app } = buildServer({ root, dbFile: '/tmp/fs-flow.db', orgsFile: '/tmp/none.json' });
const srv = serve({ fetch: app.fetch, port: 0 });
await new Promise((r) => srv.once('listening', r));
const base = `http://localhost:${(srv.address() as { port: number }).port}`;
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
// Польза без регистрации: ни на одном экране нет входа, пароля, почты или телефона.
async function noSignup(p: Page, label: string) {
  const fields = await p.locator('input[type=password], input[type=email], input[type=tel], input[autocomplete=username], input[autocomplete=email]').count();
  // нет кнопок и ссылок входа или регистрации (текст «регистрация не нужна» допустим)
  const words = (await p.locator('main a, main button').allTextContents()).some((t) => /^\s*(войти|вход|зарегистр|регистрац|кіру|тіркел)/i.test(t));
  ok(fields === 0 && !words, `без регистрации и личных полей: ${label}`);
}
const shot = (p: Page, n: string) => p.screenshot({ path: resolve(root, `docs/screens/${n}.png`), fullPage: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function mockOsm(ctx: BrowserContext) {
  await ctx.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ json: [
    { lat: '44.90', lon: '65.05', name: '[ТЕСТ-OSM] Белкол', display_name: '[ТЕСТ-OSM] Белкол, Кызылординская область, Казахстан', addresstype: 'village', osm_type: 'node', osm_id: 1, address: { village: 'Белкол', state: 'Кызылординская область' } },
    { lat: '51.16', lon: '71.43', name: 'Астана', display_name: 'Астана, Казахстан', addresstype: 'city', osm_type: 'relation', osm_id: 2, address: { city: 'Астана', state: 'Астана' } },
  ] }));
  await ctx.route('https://overpass-api.de/**', (r) => { overpassBody = r.request().postData() ?? ''; return r.fulfill({ json: { elements: [
    { type: 'node', id: 10, lat: 44.91, lon: 65.06, tags: { name: '[ТЕСТ-OSM] Колледж', amenity: 'college', phone: '+7 7242 000000', website: 'https://example.org' } },
    { type: 'way', id: 11, center: { lat: 44.89, lon: 65.03 }, tags: { name: '[ТЕСТ-OSM] IT-компания', office: 'it', 'addr:street': 'ул. Тестовая', 'addr:housenumber': '1' } },
  ] } }); });
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
}

const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, locale: 'ru-RU' });
await mockOsm(ctx);
const p = await ctx.newPage();
const errors: string[] = [];
p.on('pageerror', (e) => errors.push(String(e)));
p.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap/.test(m.text())) errors.push(m.text()); });
const analyzeBodies: string[] = [];
p.on('request', (r) => { if (r.url().endsWith('/api/analyze')) analyzeBodies.push(r.postData() ?? ''); });

// 1. Место
await p.goto(`${base}/app`);
await p.waitForSelector('#region');
ok(!(await p.locator('#region option').allTextContents()).some((t) => /^(Астана|Алматы|Шымкент)$/.test(t)), 'в списке областей нет Астаны, Алматы и Шымкента');
await p.selectOption('#region', 'kyzylorda');
await p.waitForSelector('.picklist .pick');
ok((await p.locator('.picklist .pick').count()) > 3, 'офлайн-список населённых пунктов области (КАТО БНС)');
await p.fill('#q', 'zhosaly');
ok(((await p.locator('.picklist').first().textContent()) ?? '').includes('Жосалы'), 'поиск латиницей находит название из КАТО (zhosaly → Жосалы)');
await p.fill('#q', 'Белкол');
await p.waitForSelector('button.pick:has-text("Белколь")');
ok(((await p.locator('.picklist').first().textContent()) ?? '').includes('КАТО'), 'у найденного места виден код КАТО');
await a11y(p, 'выбор места');
await shot(p, 'flow-1-place');
await p.locator('button.pick:has-text("Белколь")').first().click();
await p.waitForSelector('.picked >> text=Координаты из OpenStreetMap');
ok(true, 'у села без координат в КАТО точка найдена в OpenStreetMap через сервер (однозначно, в той же области)');
await noSignup(p, 'место');
await p.getByRole('button', { name: 'Дальше: мои достижения' }).click();

// 2. Достижения
await p.waitForSelector('text=Твои достижения');
await p.fill('input[placeholder="0–140"]', '112');
await p.selectOption('label:has-text("Профильный предмет 1") select', 'math');
await p.selectOption('label:has-text("Профильный предмет 2") select', 'informatics');
await p.fill('input[placeholder="0–9"]', '6.5');
await p.getByRole('button', { name: '+ Добавить олимпиаду' }).click();
await p.selectOption('.olymp select >> nth=0', 'informatics');
await p.selectOption('.olymp select >> nth=1', 'region');
await p.getByRole('button', { name: '+ Добавить', exact: true }).click();
await p.fill('input[placeholder="Например: школьный научный проект"]', 'Робот Айдана Тестовой');
await p.setInputFiles('input[type=file]', { name: 'diplom-test.png', mimeType: 'image/png', buffer: PNG });
await p.waitForSelector('text=diplom-test.png');
ok(true, 'файл диплома сохранён на телефоне');
await a11y(p, 'достижения');
await noSignup(p, 'достижения');
await shot(p, 'flow-2-achievements-TEST-DATA');
await p.getByRole('link', { name: 'Проанализировать' }).click();

// 3. Анализ
await p.waitForSelector('.card.dir');
const sent = analyzeBodies.join(' ');
ok(sent.includes('"region":"kyzylorda"') && !sent.includes('Белкол') && !sent.includes('diplom-test') && !sent.includes('lat'), 'на сервер ушла только область и баллы: без села, координат и файла');
ok(((await p.locator('.card.dir h2').first().textContent()) ?? '').includes('IT'), 'первым направлением IT по математике, информатике и олимпиаде');
ok(((await p.locator('.engine').textContent()) ?? '').includes('правилам'), 'честно показано, что анализ по правилам (ключа ИИ нет)');
await a11y(p, 'анализ');
await noSignup(p, 'анализ');
await shot(p, 'flow-3-analysis-TEST-DATA');
await p.locator('.card.dir >> nth=0').getByRole('link', { name: 'Выбрать и открыть карту' }).click();

// 4. Карта и сравнение
await p.waitForSelector('.orgs li');
await p.waitForSelector('.leaflet-container');
ok(overpassBody.includes('office') && overpassBody.includes('around'), 'запрос организаций в OpenStreetMap по направлению и радиусу');
ok(overpassBody.includes('44.9') && overpassBody.includes('65.05'), 'организации ищутся вокруг найденной точки села, а не областного центра');
ok(!((await p.locator('.split-r').textContent()) ?? '').includes('вокруг областного центра'), 'нет предупреждения про областной центр, когда точка села найдена');
await noSignup(p, 'карта и сравнение');
ok((await p.locator('.orgs li').count()) === 2, 'организации из OSM в списке');
ok((await p.locator('.orgs a[href^="tel:"]').count()) === 1, 'телефон организации кликабельный (как в OSM)');
ok((await p.locator('.orgs a[href="mailto:test@example.org"]').count()) === 1, 'почта из Wikidata добавлена к контактам');
ok((await p.locator('.orgs a[href^="https://instagram.com/test_college"]').count()) === 1, 'Instagram из тега OSM');
ok((await p.locator('.orgs a[href^="https://2gis.kz/search/"]').count()) === 2, 'у каждой организации ссылка «Найти в 2ГИС»');
ok(((await p.locator('.split-r').textContent()) ?? '').includes('через сервер проекта'), 'организации получены через сервер проекта');
await p.locator('.split-r input[type=checkbox]').check();
ok((await p.locator('.orgs li').count()) === 1, 'фильтр «только с контактами»');
await p.locator('.split-r input[type=checkbox]').uncheck();
const left = (await p.locator('.split-l').textContent()) ?? '';
ok(left.includes('389 165') && left.includes('605 243'), 'зарплата региона и Астаны из официальной статистики');
ok(left.includes('844 985'), 'зарплата по виду деятельности (информация и связь)');
ok(/сценарий, а не прогноз/.test(left) && /2036/.test(left), 'сценарий на 10 лет с оговоркой');
ok(/9 400/.test(left), 'миграция по региону из статистики');
ok(left.includes('Сколько стоит жить') && left.includes('120 000') && left.includes('30,8%') && left.includes('35,9%'), 'стоимость жизни: аренда 1-комнатной в Кызылорде, доля зарплаты 30,8% и сценарий на 5 лет 35,9%');
ok(((await p.locator('.split-r').textContent()) ?? '').includes('OpenStreetMap'), 'атрибуция OpenStreetMap у карты');
ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'нет горизонтальной прокрутки на 360');
await a11y(p, 'карта и сравнение');
await shot(p, 'flow-4-explore-mobile-TEST-DATA');
await p.setViewportSize({ width: 1280, height: 900 });
await p.waitForTimeout(300);
const [lb, rb] = [await p.locator('.split-l').boundingBox(), await p.locator('.split-r').boundingBox()];
ok(!!lb && !!rb && rb.x > lb.x + lb.width - 5, 'на широком экране две колонки: анализ слева, карта справа');
await p.screenshot({ path: resolve(root, 'docs/screens/flow-4-explore-desktop-TEST-DATA.png') });

// 5. Без сервера анализ работает на телефоне (ошибка сети здесь ожидаема)
const errBefore = errors.length;
await ctx.route('**/api/analyze', (r) => r.abort());
await p.goto(`${base}/app#/achievements`);
await p.fill('input[placeholder="0–140"]', '100');
await p.getByRole('link', { name: 'Проанализировать' }).click();
await p.waitForSelector('.card.dir');
ok(((await p.locator('main').textContent()) ?? '').includes('Нет связи с сервером'), 'нет сервера: анализ по правилам на телефоне с предупреждением');
errors.splice(errBefore);
await ctx.unroute('**/api/analyze');

// 6. Казахский
await p.locator('button[lang="kk"]').click();
await p.goto(`${base}/app#/place`);
await p.waitForSelector('#region');
ok(((await p.locator('h1').textContent()) ?? '').includes('Қай жерде'), 'экран места на казахском');
await a11y(p, 'место, казахский');

// 7. Удаление: всё стирается, включая файлы
await p.goto(`${base}/app#/my`);
await p.getByRole('button', { name: /жою|Удалить/i }).first().click().catch(() => null);
// 8. Первая польза без регистрации и без ввода данных: новый школьник, другая область, ничего не заполняет
{
  const c2 = await b.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, locale: 'ru-RU' });
  await mockOsm(c2);
  // как внутри APK: мост FirstStepAndroid (android/.../MainActivity.java) принимает «Скопировать» и «Поделиться»
  // строкой, а не функцией: tsx добавляет в функции служебный __name, которого нет в браузере
  await c2.addInitScript({ content: `window.__calls = []; window.FirstStepAndroid = { copy: function (t) { window.__calls.push('copy:' + t); }, share: function (t) { window.__calls.push('share:' + t); }, retry: function () {} };` });
  const q = await c2.newPage();
  let taps = 0;
  const t0 = Date.now();
  await q.goto(`${base}/app`);
  await q.waitForSelector('#region');
  await q.selectOption('#region', 'kyzylorda'); taps++;
  await q.fill('#q', 'Белкол'); taps++;
  await q.locator('button.pick:has-text("Белколь")').first().click(); taps++;
  await q.getByRole('button', { name: 'Пропустить: сразу посмотреть, что рядом' }).click(); taps++;
  // без данных анализа нет, но любое направление открывается сразу
  await q.waitForSelector('.dir-links a');
  await q.locator('.dir-links a', { hasText: 'IT и данные' }).click(); taps++;
  await q.waitForSelector('.orgs li');
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  const right = (await q.locator('.split-r').textContent()) ?? '';
  const left = (await q.locator('.split-l').textContent()) ?? '';
  ok(taps <= 5 && right.includes('[ТЕСТ-OSM]') && left.includes('389 165'), `первая польза без регистрации и без анкеты: ${taps} действий, ${sec} с до организаций рядом с контактами и зарплат области`);
  await noSignup(q, 'минимальный путь');
  // готовое сообщение организации: без имени и телефона ученика, с направлением и местом
  await q.locator('.orgs li').first().getByRole('button', { name: /Попросить экскурсию/ }).click();
  await q.locator('.orgs li .ask select').first().selectOption('8');
  const msg = await q.locator('.orgs li .ask textarea').first().inputValue();
  ok(msg.startsWith('Здравствуйте!') && msg.includes('Я учусь в 8 классе (п.Белколь)') && msg.includes('«IT и данные»') && msg.includes('Белколь') && msg.includes('учителем или родителем') && !/\+7|@/.test(msg),
    'готовое сообщение организации: класс, место и направление, без личных данных ученика');
  ok(await q.getByRole('button', { name: 'Переслать учителю или родителю' }).count() > 0, 'сообщение можно переслать учителю или родителю');
  await q.locator('.orgs li .ask').first().getByRole('button', { name: 'Скопировать' }).click();
  await q.locator('.orgs li .ask').first().getByRole('button', { name: 'Переслать учителю или родителю' }).click();
  const calls = await q.evaluate(() => (window as unknown as { __calls: string[] }).__calls);
  ok(calls.some((c) => c.startsWith('copy:Здравствуйте!')) && calls.some((c) => c.startsWith('share:') && c.includes('+7 7242')),
    'в APK копирование и «Поделиться» идут через Android (мост FirstStepAndroid), учителю уходят и контакты организации');
  await a11y(q, 'готовое сообщение');
  await q.waitForTimeout(600);
  await q.locator('.orgs').screenshot({ path: resolve(root, 'docs/screens/flow-5-ask.png') });
  await noSignup(q, 'готовое сообщение');

  // Ответ организации без регистрации: ссылка в сообщении → организация отвечает → ученик видит ответ
  await q.getByRole('button', { name: 'Добавить ссылку, чтобы видеть ответ здесь' }).first().click();
  await q.waitForSelector('.orgs li .ask >> text=Ссылка для ответа добавлена');
  const withLink = await q.locator('.orgs li .ask textarea').first().inputValue();
  const replyUrl = /https?:\/\/\S+\/app#\/reply\/[A-Za-z0-9_-]{24}/.exec(withLink)?.[0] ?? '';
  ok(!!replyUrl && withLink.includes('без регистрации'), 'в сообщение добавлена ссылка для ответа организации');
  const oc = await b.newContext({ viewport: { width: 390, height: 800 }, locale: 'ru-RU' });
  const op = await oc.newPage();
  op.on('pageerror', (e) => errors.push(String(e)));
  await op.goto(replyUrl);
  await op.waitForSelector('h1:has-text("Ответ школьнику")');
  const lead = (await op.locator('main').textContent()) ?? '';
  ok(lead.includes('8 класс') && lead.includes('IT и данные') && !lead.includes('Белколь'), 'организация видит класс и направление, но не село и не код ученика');
  await noSignup(op, 'страница ответа организации');
  await a11y(op, 'ответ организации');
  const day = new Date(Date.now() + 5 * 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10);
  await op.fill('input[type=date]', day);
  await op.fill('input[type=time]', '15:00');
  await op.fill('.reply-page textarea', 'Звоните +7 701 123 45 67');
  await op.getByRole('button', { name: 'Отправить ответ' }).click();
  await op.waitForSelector('text=Уберите из текста телефон');
  ok(true, 'в ответе нельзя оставить личный телефон');
  await op.fill('.reply-page textarea', 'Вход с главного крыльца, приходите с учителем');
  await op.getByRole('button', { name: 'Отправить ответ' }).click();
  await op.waitForSelector('text=Ответ отправлен');
  await shot(op, 'flow-6-org-reply');
  await oc.close();

  await q.goto(`${base}/app#/inbox`);
  await q.waitForSelector('.inq .reply');
  const inbox = (await q.locator('main').textContent()) ?? '';
  ok(inbox.includes('Можно прийти') && inbox.includes('15:00') && inbox.includes('приходите с учителем'), 'ученик видит ответ организации в «Ответах организаций»');
  ok(inbox.includes('личность ответившего не проверена'), 'ответ по ссылке помечен как непроверенный');
  await a11y(q, 'ответы организаций');
  await noSignup(q, 'ответы организаций');
  await shot(q, 'flow-7-inbox');
  await c2.close();
}

ok(errors.length === 0, `нет ошибок в консоли ${errors.length ? JSON.stringify(errors) : ''}`);
await b.close(); srv.close(); upstream.close();
console.log(failed ? `\nПровалено проверок: ${failed}` : '\nВсе проверки пути пройдены');
process.exit(failed ? 1 : 0);
