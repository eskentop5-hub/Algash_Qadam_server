// Мост к Android-оболочке (APK): там нет navigator.share, а буфер обмена в WebView работает не всегда.
// В браузере используется обычный Web API.
type Bridge = { copy(text: string): void; share(text: string): void };
const bridge = (): Bridge | undefined => (globalThis as { FirstStepAndroid?: Bridge }).FirstStepAndroid;
export const inApk = () => !!bridge();

export async function copyText(text: string): Promise<boolean> {
  const b = bridge();
  if (b) { b.copy(text); return true; }
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// 'done' — открыто окно «Поделиться»; 'cancel' — пользователь закрыл его; 'unsupported' — нужно другое действие
export async function shareText(text: string): Promise<'done' | 'cancel' | 'unsupported'> {
  const b = bridge();
  if (b) { b.share(text); return 'done'; }
  if (!navigator.share) return 'unsupported';
  try { await navigator.share({ text }); return 'done'; } catch { return 'cancel'; }
}
