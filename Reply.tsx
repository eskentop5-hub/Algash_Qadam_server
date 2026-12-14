// Страница для организации: ответ школьнику по ссылке из его сообщения. Без регистрации и без данных школьника.
// Не чат: один ответ (его можно изменить). Без телефонов, ссылок и почты в тексте: школьник видит официальные контакты из открытых данных.
import { useEffect, useState } from 'preact/hooks';
import { directionById } from '../../shared/directions';
import { api, ApiError, type InquiryView } from '../api';
import { fmtDate } from '../format';
import { useStore } from '../store';
import { Banner, useT } from './components';

const KINDS = ['yes', 'call', 'no', 'later'] as const;

export function Reply({ token }: { token: string }) {
  const T = useT();
  const s = useStore();
  const [v, setV] = useState<InquiryView | null>(null);
  const [err, setErr] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('yes');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [formErr, setFormErr] = useState('');
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

  useEffect(() => {
    api.replyView(token).then((x) => {
      setV(x);
      if (x.reply) { setKind(x.reply.kind); setDate(x.reply.date ?? ''); setTime(x.reply.time ?? ''); setText(x.reply.text ?? ''); }
    }).catch((e) => setErr(e instanceof ApiError && e.status === 404 ? T('reply.not_found') : T('reply.offline')));
  }, [token]);

  const submit = async (e: Event) => {
    e.preventDefault();
    setFormErr('');
    if (kind === 'yes' && !date) { setFormErr(T('reply.err.date_required')); return; }
    setBusy(true);
    try {
      const x = await api.replySend(token, { kind, ...(kind === 'yes' ? { date, ...(time ? { time } : {}) } : {}), ...(text.trim() ? { text: text.trim() } : {}) });
      setV(x); setSent(true);
    } catch (e2) {
      const code = e2 instanceof ApiError ? e2.code : 'network';
      setFormErr(T(['contacts_in_text', 'date_required', 'bad_date'].includes(code) ? `reply.err.${code}` : 'reply.offline'));
    } finally { setBusy(false); }
  };

  if (err) return <section><h1>{T('reply.title')}</h1><Banner kind="warn">{err}</Banner></section>;
  if (!v) return <section><h1>{T('reply.title')}</h1><p>{T('common.loading')}</p></section>;
  const dir = directionById(v.direction);
  return (
    <section class="reply-page">
      <h1>{T('reply.title')}</h1>
      <p>{T('reply.lead', { org: v.org_name, grade: v.grade ? T('intake.grade_n', { n: v.grade }) : T('reply.grade_unknown'), dir: dir?.name[s.lang] ?? v.direction, date: fmtDate(v.created_at, s.lang) })}</p>
      <p class="muted small">{T('reply.no_signup')}</p>
      {sent && <Banner kind="ok">{T('reply.sent')}</Banner>}
      {!sent && v.reply && <Banner>{T('reply.already', { date: fmtDate(v.reply.at, s.lang) })}</Banner>}
      <form onSubmit={submit}>
        <fieldset>
          <legend>{T('reply.choose')}</legend>
          {KINDS.map((k) => (
            <label key={k} class="radio"><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} /> {T(`reply.opt.${k}`)}</label>
          ))}
        </fieldset>
        {kind === 'yes' && (
          <div class="row wrap">
            <label>{T('reply.date')}<br /><input type="date" min={today} value={date} required onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
            <label>{T('reply.time')}<br /><input type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} /></label>
          </div>
        )}
        <label>{T('reply.text')} <span class="muted small">({text.length}/200)</span><br />
          <textarea rows={3} maxLength={200} value={text} placeholder={T('reply.text_ph')} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
        </label>
        <p class="muted small">{T('reply.rules')}</p>
        {formErr && <Banner kind="warn">{formErr}</Banner>}
        <button class="btn btn-primary" type="submit" disabled={busy}>{busy ? T('common.loading') : v.reply ? T('reply.update') : T('reply.send')}</button>
      </form>
      <p class="muted small">{T('reply.about')}</p>
    </section>
  );
}
