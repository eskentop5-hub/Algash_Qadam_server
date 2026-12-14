import { useState } from 'preact/hooks';
import { isOpen, matchOpportunities, openSlots, WEIGHTS } from '../../shared/matching';
import { ApiError, api, ensureSession } from '../api';
import { fmtDate, fmtSlot, fmtGrades } from '../format';
import { getState, mySkills, patch, useStore } from '../store';
import { IntroBox, Passport, PathChain, ReportBox } from './Passport';
import { Banner, Cover, EvidenceChip, FlagNote, errText, reasonText, srcHost, summary, title, useT, type Ctx } from './components';

export function Detail({ ctx, id }: { ctx: Ctx; id: string }) {
  const T = useT();
  const s = useStore();
  const [slotId, setSlotId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'warn' | 'ok'; text: string } | null>(null);

  if (ctx.loading) return <p>{T('common.loading')}</p>;
  const o = ctx.catalog?.items.find((i) => i.id === id);
  if (!o) return <Banner kind="error">{T('detail.not_found')} <a href="#/list">←</a></Banner>;

  const now = new Date();
  const outdated = ctx.srv?.outdated.includes(o.id) ?? false;
  const open = isOpen(o, now) && !outdated;
  const slots = openSlots(o, now);
  const connected = ctx.srv ? ctx.srv.connected_orgs.includes(o.org.id) : true; // не знаем: пробуем, сервер проверит
  const p = s.profile;
  const gradeOk = p ? o.grades.includes(p.grade) : false;
  const m = p ? matchOpportunities({ ...p, lang: s.lang }, [o], now, { anyLanguage: true, includeUnverified: true, skills: mySkills() })[0] : undefined;

  const pending = o.evidence.review === 'pending';
  let block: string | null = null;
  if (pending) block = T('evidence.pending.help');
  else if (o.evidence.level === 'unverified') block = T('evidence.unverified.help');
  else if (outdated) block = T('detail.outdated');
  else if (!open) block = T('detail.closed');
  else if (!connected) block = T('detail.not_connected');

  const submit = async () => {
    if (!o.on_request && !slotId) { setMsg({ kind: 'error', text: T('detail.no_slot') }); return; }
    setBusy(true); setMsg(null);
    try {
      const sid = await ensureSession();
      const { code } = await api.apply(sid, o.id, o.on_request ? null : slotId);
      patch({ codes: [code, ...getState().codes.filter((c) => c !== code)] });
      location.hash = `#/s/${code}`;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('error', 500);
      if (err.isNetwork) {
        // нет сети: сохраняем на телефоне, отправим позже. Честно говорим, что это ещё не заявка.
        patch({ outbox: [...getState().outbox, { id: `${Date.now()}`, opportunityId: o.id, slotId: o.on_request ? null : slotId, at: new Date().toISOString() }] });
        setMsg({ kind: 'warn', text: T('detail.queued') });
      } else if (err.code === 'duplicate' && typeof err.body.code === 'string') {
        const dup = err.body.code;
        patch({ codes: [dup, ...getState().codes.filter((c) => c !== dup)] });
        location.hash = `#/s/${dup}`; // уже подавал: показываем ту же заявку
      } else setMsg({ kind: 'error', text: errText(err.code, T) });
    } finally { setBusy(false); }
  };

  return (
    <article>
      <p><a href="#/list">← {T('nav.list')}</a></p>
      <Cover o={o} />
      <p class="opp-org">{o.org.name}</p>
      <h1>{title(o)}</h1>
      <p class="muted">{T(`kind.${o.kind}`)}{o.group_only ? ` · ${T('detail.group')}` : ''}</p>
      {pending && <Banner kind="warn">{T('evidence.pending.help')}</Banner>}
      <FlagNote o={o} />
      <p>{summary(o)}</p>
      <p class="safe">🛡 {T('detail.safe')}</p>

      <Passport o={o} />

      <section class="evidence">
        <h2>{T('detail.source')}</h2>
        <p>{pending ? <span class="chip ev-pending"><span aria-hidden="true">…</span> {T('evidence.pending')}</span> : <EvidenceChip level={o.evidence.level} />}
          {o.evidence.source_kind && <span class="muted small"> · {T(`card.kind.${o.evidence.source_kind}`)}</span>}</p>
        {!pending && <p class="muted">{T(`evidence.${o.evidence.level}.help`)}</p>}
        <p>{o.evidence.source_note}</p>
        {o.evidence.source_url && <p><a class={pending ? 'btn btn-primary btn-block-sm' : ''} href={o.evidence.source_url} target="_blank" rel="noopener noreferrer">{T('detail.open_source')}: {srcHost(o.evidence.source_url)} ↗</a> <span class="muted small">({T('common.open_new')})</span></p>}
        <p class="muted">{pending ? T('detail.found', { date: fmtDate(o.evidence.verified_at, s.lang) }) : T('detail.verified', { date: fmtDate(o.evidence.verified_at, s.lang), by: o.evidence.verified_by ?? '' })}</p>
        {o.evidence.confirmed_on && <p class="muted">{T('detail.confirmed_on', { date: fmtDate(o.evidence.confirmed_on, s.lang) })}</p>}
        <p class="muted">{T('detail.expires', { date: fmtDate(o.expires_at, s.lang) })}</p>
      </section>

      <section>
        <h2>{T('detail.when')}</h2>
        {o.on_request ? <p>{T('card.on_request')}</p> : (
          <fieldset>
            <legend class="sr">{T('detail.choose')}</legend>
            {slots.map((sl) => (
              <label class={`pick ${slotId === sl.id ? 'on' : ''}`} key={sl.id}>
                <input type="radio" name="slot" checked={slotId === sl.id} onChange={() => setSlotId(sl.id)} />{' '}
                {fmtSlot(sl.start, sl.end, s.lang)} · {sl.where}
              </label>
            ))}
            {slots.length === 0 && <p>{T('detail.closed')}</p>}
          </fieldset>
        )}
      </section>

      {m && (
        <section>
          <h2>{T('detail.why')}</h2>
          <PathChain o={o} interest={(m.item.interests.find((i) => p!.interests.includes(i)) ?? m.item.interests[0])} />
          <ul class="reasons">{m.reasons.map((r) => <li key={r.key}>{reasonText(r, T)}</li>)}</ul>
          <h3>{T('detail.missing')}</h3>
          {m.missing.length ? <ul class="reasons">{m.missing.map((r) => <li key={r.key}>{T(r.key)}</li>)}</ul> : <p class="muted">{T('detail.missing_none')}</p>}
          <h3>{T('detail.calc')}</h3>
          <table class="parts">
            <tbody>
              {(['interest', 'format', 'time', 'evidence', 'soon'] as const).map((k) => (
                <tr key={k}>
                  <th scope="row">{T(`how.w.${k}`)}</th>
                  <td>{Math.round(WEIGHTS[k] * 100)}%</td>
                  <td>
                    <svg class="bar" width="80" height="8" viewBox="0 0 80 8" aria-hidden="true"><rect width="80" height="8" rx="4" fill="#E5DFD0" /><rect width={Math.round(m.parts[k] * 80)} height="8" rx="4" fill="#0B6E5B" /></svg>
                    {Math.round(m.parts[k] * 100)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section class="apply">
        {!p ? <Banner><a href="#/intake">{T('intake.title')} →</a></Banner>
          : !gradeOk ? <Banner kind="warn">{T('intake.grade_n', { n: p.grade })} ≠ {fmtGrades(o.grades, (n) => T('intake.grade_n', { n }))}</Banner>
          : block ? <Banner kind="warn">{block}</Banner>
          : (
            <>
              <p class="muted">{T('detail.apply_note')}</p>
              <button class={`btn btn-primary ${msg?.kind === 'error' ? 'is-error' : ''}`} disabled={busy} aria-busy={busy} onClick={submit}>{busy ? T('detail.sending') : T('detail.apply')}</button>
            </>
          )}
        {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      </section>
      <IntroBox o={o} />
      {s.notes[o.id] && <Banner>{T('note.have')}: {s.notes[o.id]}</Banner>}
      <ReportBox o={o} status={T(`evidence.${o.evidence.level}`)} />
    </article>
  );
}
