// Шрифт Inter подключается только как улучшение: при медленной сети, экономии трафика и слабом
// устройстве остаётся системный шрифт (Roboto/Noto на Android тоже содержит все казахские буквы).
export function goodConnection(): boolean {
  const n = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (n.connection?.saveData) return false;
  if (n.connection?.effectiveType && n.connection.effectiveType !== '4g') return false;
  if (n.deviceMemory && n.deviceMemory < 2) return false;
  return true;
}
export function loadFonts() {
  if (!goodConnection()) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = '/fonts.css';
  document.head.appendChild(l);
}
