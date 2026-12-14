import type { OrgMap } from './orgs';

// Необязательное уведомление организатору в Telegram.
// Включается, если заданы TELEGRAM_BOT_TOKEN и у организации есть telegramChatId.
// ВНИМАНИЕ: в этой сборке не проверялось с реальным ботом. Без него панель организатора работает как раньше.
export function makeTelegramNotifier(botToken: string | undefined, getOrgs: () => OrgMap, baseUrl?: string) {
  if (!botToken) return undefined;
  return (orgId: string, text: string) => {
    const org = getOrgs()[orgId];
    if (!org?.telegramChatId) return;
    const link = baseUrl ? `\n${baseUrl}/app#/org/${org.token}` : '';
    void fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: org.telegramChatId, text: text + link }),
    }).catch(() => { /* не критично */ });
  };
}
