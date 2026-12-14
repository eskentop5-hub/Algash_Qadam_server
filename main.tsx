import { render } from 'preact';
import { App } from './ui/App';
import { detectLang } from './i18n';
import { getState, patch } from './store';
import './base.css';
import './styles.css';
import { loadFonts } from './fontload';

// Первый запуск: язык по браузеру. Метка группы теста из ссылки ?c=test1 (нужна для метрики).
try {
  const first = !localStorage.getItem('fs:v1');
  if (first) patch({ lang: detectLang(getState().lang) });
  const c = new URLSearchParams(location.search).get('c');
  if (c && /^[a-z0-9_-]{1,20}$/.test(c)) patch({ cohort: c });
} catch { /* localStorage недоступен: работаем без сохранения */ }

const root = document.getElementById('app')!;
root.textContent = ''; // убрать заглушку «Загрузка…», иначе она останется рядом с приложением
render(<App />, root);
loadFonts();

// Service worker: оболочка и каталог работают без сети.
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !import.meta.env.DEV) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => null); });
}
