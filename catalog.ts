// Загрузка и проверка каталога из YAML. Только сервер и скрипты.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { opportunitySchema, placeSchema } from './schema';
import type { Catalog, Opportunity, SourceFlag, SyncSummary } from './types';
import { readSources, readSyncState, sourceForUrl } from './sources';

export interface BuildOptions {
  dir: string;
  placeFile: string;
  allowDemo?: boolean; // только для тестов: в боевой каталог is_demo попадать не может
  now?: Date;
  candidatesDir?: string;  // кандидаты из открытых источников: показываются с пометкой «ждёт проверки», заявку подать нельзя
  photosDir?: string;      // public/photos: файл фото должен существовать и весить не больше 120 КБ
  registryFile?: string;   // реестр источников data/sources/registry.yml
  syncStateFile?: string;  // журнал проверки источников data/sync/state.json (пишет npm run sync)
}

export const PHOTO_MAX_BYTES = 120 * 1024;
export const RECHECK_DAYS = 60;
export interface BuildResult { catalog: Catalog; errors: string[]; warnings: string[]; files: number }

export function buildCatalog(opts: BuildOptions): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const now = opts.now ?? new Date();
  const place = placeSchema.parse(JSON.parse(readFileSync(opts.placeFile, 'utf-8')));
  const items: Opportunity[] = [];
  const seen = new Set<string>();

  const list = (dir?: string) => (dir && existsSync(dir)
    ? readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f) && !f.startsWith('_')).map((f) => ({ dir, f, cand: dir === opts.candidatesDir }))
    : []);
  const files = [...list(opts.dir), ...list(opts.candidatesDir)];

  for (const { dir, f, cand } of files) {
    let doc: unknown;
    try {
      doc = parse(readFileSync(join(dir, f), 'utf-8'));
    } catch (e) {
      errors.push(`${f}: не удалось прочитать YAML (${(e as Error).message})`);
      continue;
    }
    const list = Array.isArray(doc) ? doc : doc ? [doc] : [];
    list.forEach((raw, idx) => {
      const where = `${f}[${idx}]`;
      const r = opportunitySchema.safeParse(raw);
      if (!r.success) {
        for (const iss of r.error.issues) errors.push(`${where} ${iss.path.join('.') || '(корень)'}: ${iss.message}`);
        return;
      }
      const o = r.data as Opportunity;
      if (cand && o.evidence.review !== 'pending') { errors.push(`${where}: в data/candidates только записи с review: pending (${o.id})`); return; }
      if (!cand && o.evidence.review === 'pending') { errors.push(`${where}: review: pending должен лежать в data/candidates, а не в opportunities (${o.id})`); return; }
      if (o.photo) {
        const pf = opts.photosDir ? join(opts.photosDir, o.photo.file) : null;
        if (!pf || !existsSync(pf)) { errors.push(`${where}: нет файла фото public/photos/${o.photo.file}`); return; }
        if (statSync(pf).size > PHOTO_MAX_BYTES) { errors.push(`${where}: фото ${o.photo.file} больше 120 КБ, сожмите его`); return; }
      }
      if (o.is_demo && !opts.allowDemo) {
        errors.push(`${where}: is_demo: true нельзя в боевом каталоге (${o.id})`);
        return;
      }
      if (seen.has(o.id)) { errors.push(`${where}: повторяется id ${o.id}`); return; }
      seen.add(o.id);
      // Местная запись без явной области относится к области пилота из config/place.json.
      // Без этого подбор «в моей области» её не находит (item.region пустой).
      if (o.scope === 'local' && !o.region) o.region = place.id;
      // предупреждения, которые не блокируют сборку
      const ageDays = (+now - +new Date(o.evidence.verified_at)) / 86_400_000;
      if (ageDays > 30 && !cand) warnings.push(`${where} (${o.id}): проверено более 30 дней назад, перепроверьте`);
      if (new Date(o.expires_at) <= now) warnings.push(`${where} (${o.id}): срок истёк, возможность не будет показана как открытая`);
      items.push(o);
    });
  }

  // Пометки из журнала проверки источников. Они не меняют уровень доказательности: только предупреждают.
  const sources = opts.registryFile ? readSources(opts.registryFile) : [];
  const state = opts.syncStateFile ? readSyncState(opts.syncStateFile) : { sources: {} };
  for (const o of items) {
    const flags: SourceFlag[] = [];
    const src = o.evidence.source_url ? sourceForUrl(sources, o.evidence.source_url) : undefined;
    const st = src ? state.sources[src.id] : undefined;
    if (st?.unavailable) flags.push('source_unavailable');
    else if (st?.hash && st.baseline_hash && st.hash !== st.baseline_hash) flags.push('source_changed');
    const age = (+now - +new Date(o.evidence.verified_at)) / 86_400_000;
    if (o.evidence.review !== 'pending' && age > RECHECK_DAYS) flags.push('check_overdue');
    if (flags.length) { o.flags = flags; warnings.push(`${o.id}: ${flags.join(', ')}`); }
  }
  const attempts = Object.values(state.sources).map((x) => x.last_attempt).filter(Boolean) as string[];
  const successes = Object.values(state.sources).map((x) => x.last_success).filter(Boolean) as string[];
  const sync: SyncSummary = {
    sources: sources.length,
    auto: sources.filter((x) => x.method !== 'manual' && x.enabled).length,
    last_attempt: attempts.sort().at(-1) ?? null,
    last_success: successes.sort().at(-1) ?? null,
  };

  items.sort((a, b) => a.id.localeCompare(b.id));
  const body = JSON.stringify(items);
  const catalog: Catalog = {
    version: createHash('sha1').update(body).digest('hex').slice(0, 10),
    generated_at: now.toISOString(),
    place,
    items,
    sync,
  };
  return { catalog, errors, warnings, files: files.length };
}
