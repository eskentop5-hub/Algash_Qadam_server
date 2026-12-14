// npm run metrics [-- cohort]: печатает confirmed/began для одной метрики. Читает базу напрямую.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb } from '../server/db';
import { computeMetrics } from '../server/app';

const cohort = process.argv[2];
const db = openDb(process.env.DB_FILE ?? resolve(import.meta.dirname, '../data/app.db'));
let windowHours: number | null = null;
try { const w = JSON.parse(readFileSync(resolve(import.meta.dirname, '../config/metric.json'), 'utf-8')).window_hours; if (typeof w === 'number' && w > 0) windowHours = w; } catch { /* нет файла */ }
const m = computeMetrics(db, cohort, windowHours);
console.log(`Когорта: ${m.cohort}`);
console.log(`Окно: ${m.window}`);
console.log(`Начали сценарий (N): ${m.began}`);
console.log(`Подали заявку: ${m.applied}`);
console.log(`Подтверждено организатором (K): ${m.confirmed}  → метрика ${m.text}`);
console.log(`Состоялось: ${m.attended}`);
console.log(m.note);
if (m.gap_signals.length) { console.log('\nСигналы «здесь предложения нет» (интерес, этап, область, число):'); for (const g of m.gap_signals as { interest: string; stage: string; scope: string; n: number }[]) console.log(`  ${g.interest} / ${g.stage} / ${g.scope}: ${g.n}`); }
