import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app';
import { openDb } from './db';
import { loadOrgs, type OrgMap } from './orgs';
import { makeTelegramNotifier } from './notify';
import type { Catalog } from '../shared/types';

export interface ServerOptions {
  root: string;            // корень проекта
  dbFile?: string;
  catalogFile?: string;
  orgsFile?: string;
  distDir?: string;
  adminKey?: string;
  now?: () => Date;
}

export function buildServer(o: ServerOptions) {
  const dbFile = o.dbFile ?? process.env.DB_FILE ?? resolve(o.root, 'data/app.db');
  const distDir = o.distDir ?? resolve(o.root, 'dist');
  const catalogFile = o.catalogFile ?? process.env.CATALOG_FILE ??
    (existsSync(resolve(distDir, 'catalog.json')) ? resolve(distDir, 'catalog.json') : resolve(o.root, 'public/catalog.json'));
  const orgsFile = o.orgsFile ?? process.env.ORGS_FILE ?? resolve(o.root, 'data/private/orgs.json');
  const db = openDb(dbFile);

  // Каталог и организации перечитываются при изменении файла (не чаще раза в 5 секунд).
  const watch = <T>(file: string, read: () => T, fallback: T) => {
    let value = fallback, mtime = -1, checked = 0;
    return () => {
      const t = Date.now();
      if (t - checked < 5000 && mtime !== -1) return value;
      checked = t;
      try {
        const m = statSync(file).mtimeMs;
        if (m !== mtime) { value = read(); mtime = m; }
      } catch { value = fallback; mtime = -2; }
      return value;
    };
  };
  const empty: Catalog = { version: 'empty', generated_at: new Date(0).toISOString(), items: [],
    place: { id: 'none', name: { ru: '', kk: '' }, defaultLang: 'kk', utcOffset: '+05:00' } };
  const getCatalog = watch<Catalog>(catalogFile, () => JSON.parse(readFileSync(catalogFile, 'utf-8')), empty);
  const getFileOrgs = watch<OrgMap>(orgsFile, () => loadOrgs(orgsFile), {});
  // Демо для жюри: тестовая организация demo-org с публичной ссылкой. Даёт доступ только к её [ТЕСТ]-заявкам.
  const demoToken = process.env.DEMO_MODE === '1' ? process.env.DEMO_ORG_TOKEN ?? '' : '';
  const getOrgs = (): OrgMap => (demoToken.length >= 20 ? { ...getFileOrgs(), 'demo-org': { token: demoToken } } : getFileOrgs());

  let metricWindowHours: number | null = null;
  try {
    const w = JSON.parse(readFileSync(resolve(o.root, 'config/metric.json'), 'utf-8')).window_hours;
    if (typeof w === 'number' && w > 0) metricWindowHours = w;
  } catch { /* файла нет: окно не задано */ }
  const cohorts = (process.env.COHORTS ?? '').split(',').map((x) => x.trim()).filter(Boolean);

  const api = createApp({
    db, getCatalog, getOrgs, now: o.now, cohorts, metricWindowHours,
    live: {
      overpass: process.env.OVERPASS_URLS ? process.env.OVERPASS_URLS.split(',') : undefined,
      nominatim: process.env.NOMINATIM_URL || undefined,
      wikidata: process.env.WIKIDATA_URL || undefined,
      userAgent: process.env.LIVE_USER_AGENT || undefined,
      placesDir: existsSync(resolve(distDir, 'places')) ? resolve(distDir, 'places') : resolve(o.root, 'public/places'),
    },
    ai: { apiKey: process.env.ANTHROPIC_API_KEY || undefined, model: process.env.ANTHROPIC_MODEL || undefined, baseUrl: process.env.ANTHROPIC_BASE_URL || undefined },
    adminKey: o.adminKey ?? process.env.ADMIN_KEY,
    notify: makeTelegramNotifier(process.env.TELEGRAM_BOT_TOKEN, getOrgs, process.env.PUBLIC_URL),
  });

  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin'); // OpenStreetMap просит Referer для плиток и поиска
    c.header('X-Frame-Options', 'DENY');
    c.header('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    c.header('Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; " +
      // карта: плитки OpenStreetMap; поиск сёл (Nominatim) и организаций (Overpass) идёт из браузера напрямую
      "img-src 'self' data: blob: https://tile.openstreetmap.org; " +
      "connect-src 'self' https://nominatim.openstreetmap.org https://overpass-api.de; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  });
  app.use('/api/*', compress());
  app.route('/', api);

  // Статика. Файлы уже сжаты при сборке (.br и .gz рядом), сервер отдаёт готовое без нагрузки на CPU.
  app.use('*', async (c, next) => {
    await next();
    const p = new URL(c.req.url).pathname;
    if (c.res.status !== 200) return;
    if (p.startsWith('/assets/')) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    else c.header('Cache-Control', 'no-cache'); // index.html, sw.js, catalog.json: всегда сверять версию
  });
  const rel = distDir.startsWith(process.cwd()) ? './' + distDir.slice(process.cwd().length + 1) : distDir;
  app.use('*', serveStatic({ root: rel, precompressed: true }));
  // `/app` без косой черты и любые адреса внутри `/app/` отдают рабочую часть, остальное главную страницу.
  const appIndex = serveStatic({ path: resolve(distDir, 'app/index.html') });
  app.get('/app', appIndex);
  app.get('/app/*', appIndex);
  app.get('*', serveStatic({ path: resolve(distDir, 'index.html') }));
  return { app, db };
}
