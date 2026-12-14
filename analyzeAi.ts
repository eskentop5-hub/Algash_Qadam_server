// Необязательное пояснение результата прозрачных правил (Claude, Anthropic API).
// Направления, порядок, fit, причины и шаги всегда вычисляются shared/analyze.ts.
// Модель получает только эти уже вычисленные направления и коды причин, без исходной анкеты.
// Имена, названия достижений, документы, школа, населённый пункт и контакты не отправляются.
// Команда должна проверить актуальные условия Anthropic и меры для несовершеннолетних до включения API.
import { analyzeRules, type AnalyzeInput, type AnalyzeResult } from '../shared/analyze';
import { DIRECTIONS } from '../shared/directions';

export interface AiConfig { apiKey?: string; model?: string; baseUrl?: string; timeoutMs?: number }

const SYSTEM = `Ты редактор коротких пояснений в школьном сервисе профориентации.
Алгоритм уже выбрал направления и вычислил причины. Не меняй решения.
Сделай по одному короткому пояснению на каждый переданный id, опираясь только на его название и список причин.
Не добавляй факты, оценки способностей, вероятность поступления, гранты, работу, зарплаты, цены, контакты или советы.
Не меняй набор направлений и не предлагай новые. Ответ только JSON: {"explanations":[{"id":"...","text":"..."}]}.
Язык: lang. Каждое объяснение — одно предложение до 140 знаков. Если нельзя безопасно перефразировать причины, верни пустое explanations.`;

export async function analyzeWithAi(inp: AnalyzeInput, lang: 'ru' | 'kk', cfg: AiConfig): Promise<AnalyzeResult> {
  const rules = analyzeRules(inp);
  if (!cfg.apiKey || rules.directions.length === 0) return rules;
  // Передаём только результат правил. Не отправляем ни профиль, ни исходные достижения.
  const payload = {
    lang,
    directions: rules.directions.map((d) => ({
      id: d.id,
      name: DIRECTIONS.find((x) => x.id === d.id)?.name[lang] ?? d.id,
      fit: d.fit,
      reasons: d.reasons.map((r) => ({ key: r.key, params: r.params ?? {} })),
    })),
  };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), cfg.timeoutMs ?? 20_000);
  try {
    const res = await fetch(`${cfg.baseUrl ?? 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: cfg.model ?? 'claude-haiku-5-5',
        max_tokens: 500,
        temperature: 0.1,
        system: SYSTEM,
        messages: [{ role: 'user', content: JSON.stringify(payload) }],
      }),
    });
    if (!res.ok) throw new Error(`ai_http_${res.status}`);
    const body = await res.json() as { content?: { type: string; text?: string }[]; model?: string };
    const raw = body.content?.find((c) => c.type === 'text')?.text ?? '';
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as { explanations?: unknown };
    const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 140) : '');
    const noUnsupportedMoney = (s: string) => !/(тенге|теңге|₸|\$|зарплат|жалақ|salary|грант|грантқа|поступлен|жұмысқа)/i.test(s);
    const allowed = new Set(rules.directions.map((d) => d.id));
    const explanations = new Map<string, string>();
    for (const item of Array.isArray(json.explanations) ? json.explanations : []) {
      if (!item || typeof item !== 'object') continue;
      const x = item as { id?: unknown; text?: unknown };
      if (typeof x.id !== 'string' || !allowed.has(x.id) || explanations.has(x.id)) continue;
      const text = clean(x.text);
      if (text && noUnsupportedMoney(text)) explanations.set(x.id, text);
    }
    if (explanations.size === 0) throw new Error('ai_empty');
    return {
      ...rules,
      engine: 'ai',
      model: body.model ?? cfg.model,
      directions: rules.directions.map((d) => ({ ...d, ai_explanation: explanations.get(d.id) })),
    };
  } catch (e) {
    // Ошибка/мусор от модели не меняет результат правил.
    return { ...rules, notes: [{ key: 'an.n.ai_failed', params: { why: (e as Error).message.slice(0, 40) } }, ...rules.notes] };
  } finally { clearTimeout(t); }
}
