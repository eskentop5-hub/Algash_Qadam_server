import { useEffect, useState } from 'preact/hooks';
import { ApiError, api, type OrgReq, type OrgView } from '../api';
import { fmtSlot } from '../format';
import { useStore } from '../store';
import { Banner, StatusBadge, errText, useT } from './components';

type Mode = { code: string; kind: 'confirm' | 'propose' } | null;

export default function Organizer({ token }: { token: string }) {
  const T = useT();
  const s = useStore();
  const [view, setView] = useState<OrgView | null>(null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<Mode>(null);
  const [message, setMessage] = useState('');
  const [slot, setSlot] = useState('');

  const load = async () => {
    try { setView(await api.orgList(token)); setErr(''); }
    catch (e) { setErr(e instanceof ApiError ? e.code : 'error'); }
  };
  useEffect(() => {
    void load();
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, s.lite ? 60_000 : 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (err === 'unauthorized') return <Banner kind="error">{T('org.invalid')}</Banner>;
  if (!view) return err ? <Banner kind="error">{errText(err, T)} <button class="btn" onClick={load}>{T('common.retry')}</button></Banner> : <p>{T('common.loading')}</p>;

  const opp = (id: string) => view.opportunities.find((o) => o.id === id);
  const send = async (code: string, status: string, extra: { message?: string; proposedSlotId?: string } = {}) => {
    try { await api.orgStatus(token, code, { status, ...extra }); setMode(null); setMessage(''); setSlot(''); setErr(''); await load(); }
    catch (e) { setErr(e instanceof ApiError ? e.code : 'error'); }
  };

  const groups: [string, (r: OrgReq) => boolean][] = [
    [T('org.new'), (r) => r.status === 'submitted'],
    [T('org.waiting'), (r) => r.status === 'seen' || r.status === 'proposed_other'],
    [T('org.confirmed'), (r) => r.status === 'confirmed'],
    [T('org.closed'), (r) => !['submitted', 'seen', 'proposed_other', 'confirmed'].includes(r.status)],
  ];

  const row = (r: OrgReq) => {
    const o = opp(r.opportunity_id);
    const sl = o?.slots.find((x) => x.id === r.slot_id);
    const active = mode?.code === r.code ? mode : null;
    const needMsg = o?.on_request;
    return (
      <article class="card" key={r.code}>
        <h3>{o ? o.title[s.lang] : r.opportunity_id}</h3>
        <p><strong class="mono">{r.code}</strong> · <StatusBadge status={r.status} /></p>
        <p class="muted">
          {T('org.grade', { grade: r.grade })} · {r.interests.map((i) => T(`interest.${i}`)).join(', ')}
          {sl ? ` · ${fmtSlot(sl.start, sl.end, s.lang)}` : o?.on_request ? ` · ${T('card.on_request')}` : ''}
        </p>
        {r.org_message && <p>{r.org_message}</p>}

        {!active && (
          <div class="row wrap">
            {r.status === 'submitted' && <button class="btn btn-ghost" onClick={() => send(r.code, 'seen')}>{T('org.seen')}</button>}
            {(r.status === 'submitted' || r.status === 'seen') && <>
              <button class="btn btn-primary" onClick={() => (needMsg ? setMode({ code: r.code, kind: 'confirm' }) : send(r.code, 'confirmed'))}>{T('org.confirm')}</button>
              <button class="btn" onClick={() => setMode({ code: r.code, kind: 'propose' })}>{T('org.propose')}</button>
              <button class="btn btn-ghost" onClick={() => send(r.code, 'declined')}>{T('org.decline')}</button>
            </>}
            {r.status === 'confirmed' && <>
              <button class="btn btn-primary" onClick={() => send(r.code, 'attended')}>{T('org.attended')}</button>
              <button class="btn btn-ghost" onClick={() => send(r.code, 'no_show')}>{T('org.no_show')}</button>
            </>}
          </div>
        )}

        {active && (
          <form onSubmit={(e) => {
            e.preventDefault();
            if (active.kind === 'confirm') void send(r.code, 'confirmed', { message });
            else void send(r.code, 'proposed_other', { message: message || undefined, proposedSlotId: slot || undefined });
          }}>
            {active.kind === 'confirm' && <p class="muted">{T('org.message_needed')}</p>}
            <label>{T('org.message')}
              <input value={message} maxLength={140} required={active.kind === 'confirm'} onInput={(e) => setMessage((e.target as HTMLInputElement).value)} />
            </label>
            {active.kind === 'propose' && o && o.slots.length > 0 && (
              <label>{T('org.pick_slot')}
                <select value={slot} onChange={(e) => setSlot((e.target as HTMLSelectElement).value)}>
                  <option value="">—</option>
                  {o.slots.map((x) => <option key={x.id} value={x.id}>{fmtSlot(x.start, x.end, s.lang)}</option>)}
                </select>
              </label>
            )}
            <div class="row wrap">
              <button class="btn btn-primary" type="submit">{T('org.send')}</button>
              <button class="btn btn-ghost" type="button" onClick={() => setMode(null)}>{T('org.cancel')}</button>
            </div>
          </form>
        )}
      </article>
    );
  };

  return (
    <section>
      <h1>{T('org.title')}</h1>
      <p class="muted">{view.org} · <button class="link" onClick={load}>{T('org.refresh')}</button></p>
      {err && <Banner kind="error">{errText(err, T)}</Banner>}
      {view.requests.length === 0 && <p>{T('org.none')}</p>}
      {groups.map(([label, f]) => {
        const rows = view.requests.filter(f);
        return rows.length ? <div key={label}><h2>{label} ({rows.length})</h2>{rows.map(row)}</div> : null;
      })}
      <h2>{T('org.opps')}</h2>
      {view.opportunities.map((o) => (
        <div class="card" key={o.id}>
          <strong>{o.title[s.lang]}</strong>
          {o.outdated && <p class="muted">{T('org.outdated_now')}</p>}
          <button class="btn btn-ghost" onClick={async () => { await api.orgOutdated(token, o.id, !o.outdated).catch(() => null); await load(); }}>
            {o.outdated ? T('org.unmark') : T('org.mark_outdated')}
          </button>
        </div>
      ))}
    </section>
  );
}
