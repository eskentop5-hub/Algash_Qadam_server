import { copyText } from '../native';
import { useEffect, useState } from 'preact/hooks';
import type { PublicRequest } from '../../shared/types';
import { ApiError, api } from '../api';
import { fmtSlot, makeIcs } from '../format';
import { useStore } from '../store';
import { NoteBox } from './Passport';
import { Banner, StatusBadge, errText, title, useT, type Ctx } from './components';

const LIVE = ['submitted', 'seen', 'proposed_other', 'confirmed'];
const cacheKey = (code: string) => `fs:req:${code}`;

export function Status({ ctx, code }: { ctx: Ctx; code: string }) {
  const T = useT();
  const s = useStore();
  const [req, setReq] = useState<PublicRequest | null>(() => {
    try { return JSON.parse(localStorage.getItem(cacheKey(code)) || 'null'); } catch { return null; }
  });
  const [err, setErr] = useState('');
  const [checked, setChecked] = useState('');
  const [share, setShare] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    try {
      const r = await api.status(code);
      setReq(r); setErr('');
      setChecked(new Date().toLocaleTimeString(s.lang === 'kk' ? 'kk-KZ' : 'ru-RU', { hour: '2-digit', minute: '2-digit' }));
      try { localStorage.setItem(cacheKey(code), JSON.stringify(r)); } catch { /* */ }
    } catch (e) {
      const c = e instanceof ApiError ? e.code : 'error';
      setErr(c === 'not_found' || c === 'bad_code' ? 'not_found' : c);
    }
  };

  // опрос: реже в режиме экономии трафика, и только когда вкладка видна
  useEffect(() => {
    void load();
    const every = s.lite ? 60_000 : 20_000;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && (!req || LIVE.includes(req.status))) void load();
    }, every);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, s.lite]);

  const act = async (fn: () => Promise<PublicRequest>) => {
    try { setReq(await fn()); setErr(''); } catch (e) { setErr(e instanceof ApiError ? e.code : 'error'); }
  };

  if (err === 'not_found' && !req) return <Banner kind="error">{T('status.not_found')} <a href="#/">←</a></Banner>;

  const o = req ? ctx.catalog?.items.find((i) => i.id === req.opportunity_id) : undefined;
  const slot = o?.slots.find((x) => x.id === req?.slot_id);
  const proposed = o?.slots.find((x) => x.id === req?.proposed_slot_id);
  const whenStr = slot ? fmtSlot(slot.start, slot.end, s.lang) : o?.on_request ? T('card.on_request') : '';

  const shareText = req && o ? T('share.text', {
    title: title(o), where: slot?.where ?? o.org.name, when: whenStr || '—', url: o.evidence.source_url ?? '—',
    status: T(`status.${req.status}`), code,
  }) : '';

  const downloadIcs = () => {
    if (!o || !slot) return;
    const ics = makeIcs({ uid: code, title: title(o), start: slot.start, end: slot.end, where: slot.where, description: `${o.org.name}. ${T('status.title', { code })}` });
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const a = document.createElement('a'); a.href = url; a.download = `first-step-${code}.ics`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <section>
      <p><a href="#/">← {T('nav.home')}</a></p>
      <h1>{T('status.title', { code })}</h1>
      <p class="bigcode" aria-label={code}>{code}</p>
      {!req ? <p>{T('common.loading')}</p> : (
        <>
          <p><StatusBadge status={req.status} /></p>
          <Banner kind={req.status === 'confirmed' || req.status === 'attended' ? 'ok' : req.status === 'submitted' ? 'warn' : 'info'}>
            {T(`status.hint.${req.status}`)}
          </Banner>
          {err && err !== 'not_found' && <Banner kind="warn">{err === 'network' ? T('common.offline') : errText(err, T)}</Banner>}

          {o && (
            <div class="card">
              <h3><a href={`#/opp/${o.id}`}>{title(o)}</a></h3>
              <p class="muted">{o.org.name}</p>
              {whenStr && <p>{whenStr}{slot ? ` · ${slot.where}` : ''}</p>}
            </div>
          )}

          {req.org_message && <div class="card"><strong>{T('status.org_message')}</strong><p>{req.org_message}</p></div>}
          {req.status === 'proposed_other' && proposed && <p>{fmtSlot(proposed.start, proposed.end, s.lang)} · {proposed.where}</p>}

          {req.status === 'proposed_other' && (
            <div class="row wrap">
              <button class="btn btn-primary" onClick={() => act(() => api.accept(code))}>{T('status.accept')}</button>
              <button class="btn btn-ghost" onClick={() => act(() => api.withdraw(code))}>{T('status.decline')}</button>
            </div>
          )}

          {req.status === 'confirmed' && (
            <div class="row wrap">
              {slot && <button class="btn" onClick={downloadIcs}>{T('status.calendar')}</button>}
              <button class="btn" onClick={() => setShare(!share)}>{T('status.share')}</button>
            </div>
          )}
          {share && (
            <div class="card">
              <p id="sharetext">{shareText}</p>
              <button class="btn btn-ghost" onClick={async () => { if (await copyText(shareText)) setCopied(true); }}>
                {copied ? T('common.copied') : T('common.copy')}
              </button>
            </div>
          )}

          {(req.status === 'confirmed' || req.status === 'attended') && <NoteBox oppId={req.opportunity_id} />}
          <p class="muted">{T('status.keep_code')}</p>
          {req.status === 'confirmed' && <p class="muted">{T('status.safe')}</p>}
          <div class="row wrap">
            <button class="btn btn-ghost" onClick={() => void load()}>{T('status.refresh')}</button>
            {checked && <span class="muted">{T('status.checked', { time: checked })}</span>}
            {['submitted', 'seen', 'confirmed'].includes(req.status) && (
              <button class="btn btn-ghost" onClick={() => act(() => api.withdraw(code))}>{T('status.withdraw')}</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
