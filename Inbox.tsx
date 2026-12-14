// «Ответы организаций»: обращения, отправленные с карты, и ответы организаций по ссылке. Без входа: только коды на этом телефоне.
import { useEffect, useState } from 'preact/hooks';
import { directionById } from '../../shared/directions';
import { api, ApiError, type InquiryView } from '../api';
import { fmtDate } from '../format';
import { copyText } from '../native';
import { getState, patch, useStore, type Inquiry } from '../store';
import { Banner, useT } from './components';

type V = InquiryView | 'gone' | 'err';

export function Inbox() {
  const T = useT();
  const s = useStore();
  const [views, setViews] = useState<Record<string, V>>({});
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    const out: Record<string, V> = {};
    await Promise.all(getState().inq.map(async (q) => {
      try { out[q.code] = await api.inquiry(q.code); } catch (e) { out[q.code] = e instanceof ApiError && e.status === 404 ? 'gone' : 'err'; }
    }));
    setViews(out); setBusy(false);
  };
  useEffect(() => { void load(); }, [s.inq.length]);
  const remove = async (q: Inquiry) => {
    await api.inquiryDelete(q.code).catch(() => null);
    patch({ inq: getState().inq.filter((x) => x.code !== q.code) });
  };
  const answered = Object.values(views).filter((v) => typeof v === 'object' && v.reply).length;

  return (
    <section>
      <h1>{T('inbox.title')}</h1>
      <p class="muted">{T('inbox.lead')}</p>
      {s.inq.length === 0 ? <Banner>{T('inbox.empty')} <a href="#/analysis">{T('inbox.to_map')}</a></Banner> : (
        <>
          <p class="row wrap"><b>{T('inbox.count', { n: s.inq.length, a: answered })}</b>
            <button class="btn btn-ghost" disabled={busy} onClick={() => void load()}>{busy ? T('common.loading') : T('inbox.refresh')}</button></p>
          <ul class="inbox plain">
            {s.inq.map((q) => <Item key={q.code} q={q} v={views[q.code]} onRemove={() => void remove(q)} />)}
          </ul>
          <p class="muted small">{T('inbox.safety')}</p>
        </>
      )}
    </section>
  );
}

function Item({ q, v, onRemove }: { q: Inquiry; v?: V; onRemove: () => void }) {
  const T = useT();
  const s = useStore();
  const [copied, setCopied] = useState(false);
  const dir = directionById(q.dir);
  const r = typeof v === 'object' ? v.reply : null;
  const url = `${location.origin}/app#/reply/${q.token}`;
  const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
  return (
    <li class="card inq">
      <h3>{q.org}</h3>
      <p class="muted small">{dir?.name[s.lang] ?? q.dir} · {T('inbox.sent', { date: fmtDate(q.at, s.lang) })} · <span class="mono">{q.code}</span></p>
      {v === undefined ? <p class="muted">{T('common.loading')}</p>
        : v === 'gone' ? <p class="muted">{T('inbox.gone')}</p>
          : v === 'err' ? <p class="muted">{T('inbox.offline')}</p>
            : !r ? (
              <>
                <p><span class="badge st-wait">{T('inbox.waiting')}</span></p>
                <p class="small">{T('inbox.waiting_note')}</p>
                <p><button class="btn btn-ghost" onClick={async () => setCopied(await copyText(url))}>{copied ? T('ask.copied') : T('inbox.copy_link')}</button></p>
              </>
            ) : (
              <div class="reply">
                <p><span class={`badge ${r.kind === 'yes' ? 'st-ok' : r.kind === 'no' ? 'st-bad' : 'st-wait'}`}>{T(`reply.kind.${r.kind}`)}</span></p>
                {r.kind === 'yes' && r.date && <p class="big"><b>{fmtDate(r.date, s.lang)}{r.time ? `, ${r.time}` : ''}</b></p>}
                {r.text && <blockquote>{r.text}</blockquote>}
                {r.kind === 'call' && q.contacts.phones.length > 0 && <p class="row wrap">{q.contacts.phones.map((p) => <a key={p} class="ct" href={tel(p)}>📞 {p}</a>)}</p>}
                <p class="muted small">{T('inbox.replied_at', { date: fmtDate(r.at, s.lang) })} · {T('inbox.unverified')}</p>
              </div>
            )}
      {(q.contacts.phones.length > 0 || q.contacts.emails.length > 0) && r?.kind !== 'call' && (
        <p class="small muted">{T('inbox.official')}: {[...q.contacts.phones, ...q.contacts.emails].join(', ')}</p>
      )}
      <p><button class="btn btn-ghost small" onClick={onRemove}>{T('inbox.remove')}</button></p>
    </li>
  );
}
