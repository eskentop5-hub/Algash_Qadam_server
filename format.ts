import type { Lang } from '../shared/types';

// Даты берём из самой ISO-строки (в ней уже есть +05:00), поэтому часовой пояс устройства не влияет.
const MONTHS: Record<Lang, string[]> = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  kk: ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'],
};
const WD: Record<Lang, string[]> = {
  ru: ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'],
  kk: ['жс', 'дс', 'сс', 'ср', 'бс', 'жм', 'сб'],
};

export function fmtDate(ymd: string, lang: Lang): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return lang === 'ru' ? `${d} ${MONTHS.ru[m - 1]} ${y}` : `${y} жылғы ${d} ${MONTHS.kk[m - 1]}`;
}

export function fmtSlot(startIso: string, endIso: string | undefined, lang: Lang): string {
  const [y, m, d] = startIso.slice(0, 10).split('-').map(Number);
  const wd = WD[lang][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const time = (iso: string) => iso.slice(11, 16);
  const range = endIso ? `${time(startIso)}–${time(endIso)}` : time(startIso);
  const date = lang === 'ru' ? `${d} ${MONTHS.ru[m - 1]}` : `${d} ${MONTHS.kk[m - 1]}`;
  return `${wd}, ${date}, ${range}`;
}

// Файл календаря .ics. Время переводим в UTC, чтобы любой календарь понял его одинаково.
export function makeIcs(o: { uid: string; title: string; start: string; end: string; where: string; description: string }): string {
  const z = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//first-step//KZ//', 'BEGIN:VEVENT',
    `UID:${o.uid}@first-step`, `DTSTAMP:${z(new Date().toISOString())}`,
    `DTSTART:${z(o.start)}`, `DTEND:${z(o.end)}`,
    `SUMMARY:${esc(o.title)}`, `LOCATION:${esc(o.where)}`, `DESCRIPTION:${esc(o.description)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

// Классы подряд показываем диапазоном: [7,8,9,10,11] → «7–11 класс», иначе «9 класс, 11 класс».
export function fmtGrades(grades: number[], one: (n: number | string) => string): string {
  const g = [...grades].sort((a, b) => a - b);
  const consecutive = g.length > 2 && g.every((x, i) => i === 0 || x === g[i - 1] + 1);
  return consecutive ? one(`${g[0]}–${g[g.length - 1]}`) : g.map((n) => one(n)).join(', ');
}
