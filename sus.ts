// npm run sus -- 4,2,5,1,4,2,5,1,4,2  [ещё участник ...]
// Считает SUS по стандартной формуле: нечётные (x−1), чётные (5−x), сумма × 2,5. При 3–5 участниках это ориентир.
const people = process.argv.slice(2).map((a) => a.split(',').map(Number));
if (!people.length || people.some((p) => p.length !== 10 || p.some((x) => !Number.isInteger(x) || x < 1 || x > 5))) {
  console.error('Нужно 10 ответов 1–5 через запятую на каждого участника. Пример: npm run sus -- 4,2,5,1,4,2,5,1,4,2 5,1,4,2,4,1,5,2,4,1');
  process.exit(1);
}
const scores = people.map((p) => p.reduce((s, x, i) => s + (i % 2 === 0 ? x - 1 : 5 - x), 0) * 2.5);
scores.forEach((s, i) => console.log(`Участник ${i + 1}: SUS = ${s}`));
const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
console.log(`Среднее: ${avg.toFixed(1)} из 100 (n = ${scores.length}). Ориентир: около 68 — средний уровень удобства.`);
