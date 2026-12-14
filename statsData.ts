// Официальная статистика из data/stats/kz.json (копия в /stats.json). Кэш на телефоне на случай отсутствия сети.
export interface Dataset { title: { ru: string; kk: string }; period?: string; publisher: string; source_url: string | null; secondary_url?: string; secondary_note?: string; source_note?: string; published?: string; next_publication?: string; retrieved: string; region?: string; values: Record<string, unknown> }
export interface Stats { datasets: Record<string, Dataset> }
let mem: Stats | null = null;
export async function loadStats(): Promise<Stats | null> {
  if (mem) return mem;
  try {
    const r = await fetch('/stats.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('bad');
    mem = await r.json() as Stats;
    try { localStorage.setItem('fs:stats', JSON.stringify(mem)); } catch { /* */ }
  } catch {
    try { mem = JSON.parse(localStorage.getItem('fs:stats') || 'null'); } catch { mem = null; }
  }
  return mem;
}
export const wageOf = (st: Stats, region: string) => (st.datasets.wage_region?.values[region] as [number, number, number] | undefined);
export const fmtNum = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/[\s,\u00a0\u202f]/g, ' ');
export const fmtKzt = (n: number) => `${fmtNum(n)} ₸`;
