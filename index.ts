import ru from './ru.json';
import kk from './kk.json';
import type { Lang } from '../../shared/types';

const dict: Record<Lang, Record<string, string>> = { ru, kk };

// t('status.title', { code: 'ABCD-1234' }). Если ключа нет, показываем сам ключ (это сразу видно на экране).
export function t(lang: Lang, key: string, params?: Record<string, string | number>): string {
  let s = dict[lang][key] ?? dict.ru[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function detectLang(defaultLang: Lang): Lang {
  const nav = (navigator.language || '').toLowerCase();
  if (nav.startsWith('kk')) return 'kk';
  if (nav.startsWith('ru')) return 'ru';
  return defaultLang;
}
