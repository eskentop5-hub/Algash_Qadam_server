// Главная `/`: короткая презентация на официальных цифрах (data/stats/kz.json → /stats.json), затем вход в приложение.
// Числа не зашиты в страницу: при обновлении статистики пересобирается только stats.json.
import { REGIONS } from '../../shared/regions';
import { fmtDate } from '../format';
import { goodConnection, loadFonts } from '../fontload';
import './landing.css';

type L = 'ru' | 'kk';
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s);

// Казахские тексты написаны ИИ и ждут проверки носителем.
const KK: Record<string, string> = {
  'skip': 'Мазмұнға өту', 'nav.app': 'Бастау',
  's1.kicker': 'Астана, Алматы және Шымкенттен тыс 7–11 сынып оқушыларына',
  's1.h': 'Алдымен деректер. Содан кейін алғашқы қадамың.',
  's1.lead': 'Жалақы мен көші-қон туралы ресми сандар, жетістіктеріңді талдау және үйіңнің жанындағы ұйымдар картада.',
  'cta.start': 'Елді мекенді таңдау', 'cta.facts': 'Сандарды көру ↓',
  's1.fine': 'Тіркелусіз. Аты-жөні, телефон, ЖСН және мектеп сұралмайды.',
  's2.claim': 'JUZ40 сауалнамасындағы он бірінші сынып оқушылары оқудан кейін туған қаласына оралуды жоспарламайды.',
  's2.src': 'Дереккөз: хакатон кейсінің мәтініндегі JUZ40 сауалнамасы. Бұл нақты сауалнамаға қатысушылардың жауаптары, елдегі барлық оқушылардікі емес.',
  's3.h': 'Жалақы өңірге байланысты екі есеге жуық өзгереді',
  's4.h': 'Адамдар ірі қалаларға көшеді',
  's5.claim': 'Қазақстандағы медианалық жалақы: қызметкерлердің жартысы одан аз алады. Орташасы жоғары, себебі оны үлкен жалақылар көтереді.',
  's6.h': 'Әрі қарай не болады',
  's6.1h': 'Орын', 's6.1': 'Үш ірі қаладан басқа кез келген қала немесе ауыл.',
  's6.2h': 'Жетістіктер', 's6.2': 'ҰБТ, IELTS, SAT, олимпиадалар, дипломдар. Файлдар телефонда қалады.',
  's6.3h': 'Талдау', 's6.3': 'ЖИ немесе ашық ережелер деректеріңе қарай бағыттарды таңдайды. Бұл чат емес.',
  's6.4h': 'Карта және салыстыру', 's6.4': 'Үй жанындағы ұйымдар, Астанамен салыстырғандағы жалақы және 10 жылдық сценарий.',
  'foot.1': 'Сандар: ҚР СЖРА Ұлттық статистика бюросы. Карта және ұйымдар: © OpenStreetMap қатысушылары. Елді мекендер: GeoNames. JUZ40 хакатонының жобасы.',
  'foot.2': 'Аты-жөні, телефон, ЖСН, мектеп және құпиясөз сұралмайды. IP-мекенжайды өз базамызға жазбаймыз; жиі сұрауларды шектеу үшін сервер оны жадта қысқа уақыт ұстайды.',
  'foot.how': 'Талдау қалай жұмыс істейді', 'foot.contact': 'SithOrder командасы · JUZ40 YOUTHERA HACKATHON 2026',
};
const DYN: Record<L, Record<string, string>> = {
  ru: {
    s3: 'От {min} в регионе «{minR}» до {max} в регионе «{maxR}». В Астане {ast}.',
    src: 'Источник: {who}, {period}. Опубликовано {date}, следующая публикация {next}.',
    city: 'город', avg: 'Казахстан, в среднем',
    plus: 'Прибавили людей за счёт переездов внутри страны, январь–сентябрь 2026:', minus: 'Больше всего уехало:',
    people: 'чел.', mig_more: 'По остальным регионам точных чисел в доступных источниках нет.',
    'sec.mining': 'Горное дело, нефть и газ', 'sec.finance': 'Финансы и страхование', 'sec.ict': 'Информация и связь', 'sec.science_tech': 'Наука и техника',
    'sec.transport': 'Транспорт и склады', 'sec.health': 'Здравоохранение', 'sec.arts': 'Искусство и отдых', 'sec.education': 'Образование',
    err: 'Не удалось загрузить статистику. Обновите страницу.',
  },
  kk: {
    s3: '«{minR}» өңіріндегі {min}-ден «{maxR}» өңіріндегі {max}-ге дейін. Астанада {ast}.',
    src: 'Дереккөз: {who}, {period}. {date} жарияланды, келесі жарияланым {next}.',
    city: 'қала', avg: 'Қазақстан, орташа',
    plus: 'Ел ішіндегі көшу есебінен адам саны көбейгендер, 2026 жылғы қаңтар–қыркүйек:', minus: 'Ең көп кеткендер:',
    people: 'адам', mig_more: 'Қалған өңірлер бойынша қолжетімді дереккөздерде нақты сан жоқ.',
    'sec.mining': 'Тау-кен, мұнай және газ', 'sec.finance': 'Қаржы және сақтандыру', 'sec.ict': 'Ақпарат және байланыс', 'sec.science_tech': 'Ғылым және техника',
    'sec.transport': 'Көлік және қойма', 'sec.health': 'Денсаулық сақтау', 'sec.arts': 'Өнер және демалыс', 'sec.education': 'Білім беру',
    err: 'Статистиканы жүктеу мүмкін болмады. Бетті жаңартыңыз.',
  },
};
const RU: Record<string, string> = {};
document.querySelectorAll<HTMLElement>('[data-t]').forEach((e) => { RU[e.dataset.t!] = RU[e.dataset.t!] ?? (e.textContent ?? ''); });
const fill = (s: string, p: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? ''));
const num = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/[\s,\u00a0\u202f]/g, ' ');
const kzt = (n: number) => `${num(n)} ₸`;

function readLang(): L {
  try { const l = JSON.parse(localStorage.getItem('fs:v1') || 'null')?.lang; if (l === 'ru' || l === 'kk') return l; } catch { /* */ }
  return (navigator.language || '').toLowerCase().startsWith('ru') ? 'ru' : 'kk';
}
let lang: L = readLang();

interface DS { title: { ru: string; kk: string }; period?: string; publisher: string; source_url: string | null; published?: string; next_publication?: string; retrieved: string; values: Record<string, unknown>; secondary_note?: string }
let stats: { datasets: Record<string, DS> } | null = null;

function setLang(l: L, save: boolean) {
  lang = l;
  document.documentElement.lang = l;
  document.querySelectorAll<HTMLElement>('[data-t]').forEach((e) => { const v = (l === 'kk' ? KK : RU)[e.dataset.t!]; if (v) e.textContent = v; });
  document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === l)));
  if (save) { try { const s = JSON.parse(localStorage.getItem('fs:v1') || '{}'); localStorage.setItem('fs:v1', JSON.stringify({ ...s, lang: l })); } catch { /* */ } }
  if (stats) render();
}
document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang as L, true)));

function el(tag: string, cls?: string, text?: string) { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

function srcLine(d: DS) {
  const p = el('span');
  p.append(document.createTextNode(fill(DYN[lang].src, { who: d.publisher, period: d.period ?? '', date: fmtDate(d.published ?? d.retrieved, lang), next: d.next_publication ? fmtDate(d.next_publication, lang) : '—' }) + ' '));
  if (d.source_url) { const a = el('a', '', 'stat.gov.kz ↗') as HTMLAnchorElement; a.href = d.source_url; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.appendChild(a); }
  return p;
}

function bars(box: HTMLElement, list: HTMLElement, rows: { label: string; v: number; cls: string }[]) {
  box.replaceChildren(); list.replaceChildren();
  const max = Math.max(...rows.map((r) => r.v));
  for (const r of rows) {
    const row = el('div', 'bars-row');
    const tr = el('span', 'bars-track'); const seg = el('span', `bars-seg ${r.cls}`); seg.style.setProperty('width', `${(r.v / max) * 100}%`); tr.appendChild(seg);
    row.append(el('span', 'bars-label', r.label), tr, el('span', 'bars-n wide', kzt(r.v)));
    box.appendChild(row);
    list.appendChild(el('li', '', `${r.label}: ${kzt(r.v)}`));
  }
}

function render() {
  const d = DYN[lang];
  const ds = stats!.datasets;
  const juz = ds.juz40_survey?.values.not_return_share as number | undefined;
  if (juz != null) $('#juz')!.textContent = `${String(juz).replace('.', ',')}%`;

  // 02 зарплаты по регионам
  const wr = ds.wage_region;
  if (wr) {
    const vals = wr.values as Record<string, [number, number, number]>;
    const rows = REGIONS.filter((r) => vals[r.id]).map((r) => ({ id: r.id, label: r.excluded ? `${r.name[lang]} (${d.city})` : r.name[lang], v: vals[r.id][0], cls: r.id === 'astana' ? 'ev-public_source' : r.excluded ? 'ev-pending' : 'sc-local' }))
      .sort((a, b) => b.v - a.v);
    const regs = rows.filter((r) => !REGIONS.find((x) => x.id === r.id)!.excluded);
    const mx = regs[0]; const mn = regs[regs.length - 1];
    $('#s3-claim')!.textContent = fill(d.s3, { min: kzt(mn.v), minR: mn.label, max: kzt(mx.v), maxR: mx.label, ast: kzt(vals.astana[0]) });
    bars($('#s3-bars')!, $('#s3-list')!, rows);
    $('#s3-src')!.replaceChildren(srcLine(wr));
  }

  // 03 миграция
  const mg = ds.migration_region;
  if (mg) {
    const v = mg.values as Record<string, number>;
    const name = (id: string) => REGIONS.find((r) => r.id === id)?.name[lang] ?? id;
    const plus = Object.entries(v).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const minus = Object.entries(v).filter(([, n]) => n < 0).sort((a, b) => a[1] - b[1]);
    const box = $('#s4-body')!; box.replaceChildren();
    const col = (title: string, items: [string, number][], cls: string) => {
      const c = el('div', `mig-col ${cls}`); c.appendChild(el('p', 'mig-t', title));
      const ul = el('ul');
      for (const [id, n] of items) { const li = el('li'); li.append(el('span', 'mig-n', `${n > 0 ? '+' : '−'}${num(Math.abs(n))}`), document.createTextNode(` ${name(id)}`)); ul.appendChild(li); }
      c.appendChild(ul); return c;
    };
    box.append(col(d.plus, plus, 'plus'), col(d.minus, minus, 'minus'));
    box.appendChild(el('p', 'src', d.mig_more));
    const s = $('#s4-src')!; s.replaceChildren(srcLine(mg)); if (mg.secondary_note) s.appendChild(el('span', '', ` ${mg.secondary_note}`));
  }

  // 04 медиана и зарплаты по видам деятельности
  const wn = ds.wage_national; const ws = ds.wage_sector;
  if (wn) $('#median')!.textContent = kzt(wn.values.median as number);
  if (ws && wn) {
    const rows = Object.entries(ws.values as Record<string, number>).map(([k, v]) => ({ label: d[`sec.${k}`] ?? k, v, cls: 'sc-local' }));
    rows.push({ label: d.avg, v: wn.values.average as number, cls: 'ev-public_source' });
    bars($('#s5-bars')!, $('#s5-list')!, rows.sort((a, b) => b.v - a.v));
    $('#s5-src')!.replaceChildren(srcLine(ws));
  }
}

async function load() {
  try {
    const r = await fetch('/stats.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('bad');
    stats = await r.json();
    try { localStorage.setItem('fs:stats', JSON.stringify(stats)); } catch { /* */ }
  } catch {
    try { stats = JSON.parse(localStorage.getItem('fs:stats') || 'null'); } catch { stats = null; }
  }
  if (!stats) { $('#s3-claim')!.textContent = DYN[lang].err; return; }
  render();
}

function enableReveal() {
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches || !goodConnection()) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.15 });
  document.querySelectorAll('.slide:not(.s-hero)').forEach((e) => { e.classList.add('rv'); io.observe(e); });
}

setLang(lang, false);
enableReveal();
loadFonts();
void load();
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !import.meta.env.DEV) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => null); });
}
