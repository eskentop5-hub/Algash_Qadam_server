// Паспорт возможности, цепочка «интерес → навык → возможность → действие», сообщение об ошибке,
// заметка после пробы. Идеи: паспорт с официальным источником и проверкой (как в каталогах возможностей),
// объяснимое сопоставление, честное «пока не нашли». Код написан с нуля.
import { useState } from 'preact/hooks';
import type { Interest, Opportunity } from '../../shared/types';
import { skillById } from '../../shared/skills';
import { copyText } from '../native';
import { api } from '../api';
import { fmtDate, fmtGrades } from '../format';
import { getState, patch, useStore } from '../store';
import { Banner, nextStepText, useT } from './components';

export function Unknown() {
  const T = useT();
  return <span class="muted">{T('pass.unknown')}</span>;
}

export function Passport({ o }: { o: Opportunity }) {
  const T = useT();
  const s = useStore();
  const place = o.slots[0]?.where;
  const costText = o.cost.kind === 'unknown' ? null : `${T(`cost.${o.cost.kind}`)}${o.cost.note ? ` · ${o.cost.note[s.lang]}` : ''}`;
  return (
    <section class="passport">
      <h2>{T('pass.title')}</h2>
      <dl>
        <dt>{T('pass.org')}</dt><dd>{o.org.name} <span class="muted">({T(`orgtype.${o.org.type}`)})</span></dd>
        <dt>{T('pass.what')}</dt><dd>{o.what_you_do[s.lang]}</dd>
        <dt>{T('pass.who')}</dt>
        <dd>
          {fmtGrades(o.grades, (n) => T('intake.grade_n', { n }))} · {o.languages.map((l) => (l === 'kk' ? 'Қаз' : 'Рус')).join('/')}
          {o.group_only ? ` · ${T('detail.group')}` : ''}
          {o.eligibility_note ? <><br />{o.eligibility_note[s.lang]}</> : null}
        </dd>
        <dt>{T('pass.where')}</dt><dd>{o.locality[s.lang]} · {T(`kind.${o.kind}`)} · {place ?? <Unknown />}</dd>
        <dt>{T('pass.channel')}</dt>
        <dd>{o.contact_channel
          ? <>{o.contact_channel.kind === 'website' || o.contact_channel.kind === 'form'
              ? <a href={o.contact_channel.value} target="_blank" rel="noopener noreferrer">{o.contact_channel.value}</a> : o.contact_channel.value}
            <br /><span class="muted small">{T(`channel.${o.contact_channel.basis}`)}</span></>
          : <Unknown />}</dd>
        <dt>{T('pass.cost')}</dt><dd>{costText ?? <Unknown />}</dd>
        <dt>{T('pass.next')}</dt><dd>{nextStepText(o, T)}</dd>
      </dl>
    </section>
  );
}

// Цепочка показывает, на каких данных основан каждый узел. Если данных нет, так и пишем.
export function PathChain({ o, interest }: { o: Opportunity; interest: Interest }) {
  const T = useT();
  const s = useStore();
  const mine = [...s.skillsSel, ...s.ach.filter((a) => a.title.trim()).flatMap((a) => a.skills)];
  const sk = o.skills.map(skillById).filter(Boolean);
  const pick = sk.find((k) => mine.includes(k!.id)) ?? sk[0];
  const nodes = [
    { k: 'interest', head: T('chain.interest'), main: T(`interest.${interest}`), basis: T('chain.b.answer') },
    { k: 'skill', head: T('chain.skill'), main: pick ? pick.name[s.lang] : null, basis: pick ? (mine.includes(pick.id) ? T('chain.b.skill_mine') : T('chain.b.skill_team')) : '' },
    { k: 'opp', head: T('chain.opp'), main: o.title[s.lang], basis: T('chain.b.opp', { date: fmtDate(o.evidence.verified_at, s.lang), level: T(`evidence.${o.evidence.level}`) }) },
    { k: 'act', head: T('chain.act'), main: nextStepText(o, T), basis: T('chain.b.act') },
  ];
  return (
    <ol class="chain" aria-label={T('chain.label')}>
      {nodes.map((n, i) => (
        <li key={n.k} class={n.main ? '' : 'is-gap'}>
          <span class="chain-dot" aria-hidden="true">{n.main ? i + 1 : '?'}</span>
          <div>
            <b>{n.head}</b>
            <div>{n.main ?? <Unknown />}</div>
            {n.basis && <div class="muted small">{n.basis}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

const REASONS = ['date_changed', 'cancelled', 'wrong_info', 'link_broken', 'other'] as const;

export function ReportBox({ o, status }: { o: Opportunity; status: string }) {
  const T = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [st, setSt] = useState<'idle' | 'busy' | 'ok' | 'dup' | 'error'>('idle');
  const s = useStore();
  const send = async () => {
    if (!reason) return;
    setSt('busy');
    try {
      const key = `${o.id}:${reason}`;
      if (getState().reported.includes(key)) { setSt('dup'); return; } // повтор от этого же телефона не отправляем
      await api.report(o.id, reason);
      patch({ reported: [...getState().reported, key] });
      setSt('ok');
    } catch { setSt('error'); }
  };
  if (!open) return <p><button class="btn btn-ghost" onClick={() => setOpen(true)}>{T('report.open')}</button></p>;
  return (
    <section class="report">
      <h2>{T('report.title')}</h2>
      <p class="muted">{T('report.lead', { status, date: fmtDate(o.evidence.verified_at, s.lang) })}</p>
      <fieldset>
        <legend class="sr">{T('report.title')}</legend>
        <div class="stack">
          {REASONS.map((r) => (
            <label class={`pick ${reason === r ? 'on' : ''}`} key={r}>
              <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} /> {T(`report.r.${r}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <button class={`btn btn-primary ${st === 'error' ? 'is-error' : ''} ${st === 'ok' || st === 'dup' ? 'is-success' : ''}`}
        disabled={!reason || st === 'busy' || st === 'ok' || st === 'dup'} aria-busy={st === 'busy'} onClick={send}>
        {st === 'busy' ? T('common.sending') : st === 'ok' || st === 'dup' ? `✓ ${T('report.done_short')}` : T('report.send')}
      </button>
      {st === 'ok' && <Banner kind="ok">{T('report.ok')}</Banner>}
      {st === 'dup' && <Banner kind="info">{T('report.dup')}</Banner>}
      {st === 'error' && <Banner kind="error">{T('err.network')}</Banner>}
    </section>
  );
}

// Заметка после реальной пробы. Хранится только на этом устройстве.
export function NoteBox({ oppId }: { oppId: string }) {
  const T = useT();
  const s = useStore();
  const [text, setText] = useState(s.notes[oppId] ?? '');
  const [saved, setSaved] = useState(false);
  const save = () => { patch({ notes: { ...getState().notes, [oppId]: text.trim().slice(0, 300) } }); setSaved(true); };
  return (
    <section class="note">
      <h2>{T('note.title')}</h2>
      <p class="muted">{T('note.lead')}</p>
      <label for="note">{T('note.label')}</label>
      <textarea id="note" rows={4} maxLength={300} value={text} onInput={(e) => { setText((e.target as HTMLTextAreaElement).value); setSaved(false); }} />
      <p><button class={`btn ${saved ? 'is-success' : ''}`} onClick={save}>{saved ? `✓ ${T('common.saved')}` : T('note.save')}</button></p>
    </section>
  );
}

// Короткое представление для выбранной возможности. Собирается ТОЛЬКО из того, что школьник сам ввёл,
// каждую строку можно исправить, никуда не отправляется и не прикладывается к заявке. Можно только скопировать.
export function IntroBox({ o }: { o: Opportunity }) {
  const T = useT();
  const s = useStore();
  const p = s.profile;
  const build = () => {
    const L: string[] = [T('intro.hello')];
    if (p) L.push(T('intro.me', { grade: p.grade, interests: p.interests.map((i) => T(`interest.${i}`)).join(', ') }));
    if (s.seeking.trim()) L.push(T('intro.seeking', { text: s.seeking.trim() }));
    for (const a of s.ach.filter((x) => x.title.trim())) {
      L.push(a.proof?.trim() ? T('intro.ach_proof', { title: a.title.trim(), proof: a.proof.trim() }) : T('intro.ach', { title: a.title.trim() }));
    }
    L.push(T('intro.ask', { title: o.title[s.lang] }));
    L.push(T('intro.thanks'));
    return L.join('\n');
  };
  const saved = s.intro[o.id];
  const [text, setText] = useState(saved ?? '');
  const [shown, setShown] = useState(!!saved);
  const [copied, setCopied] = useState(false);
  if (!shown) return <p><button class="btn btn-ghost" onClick={() => { setText(build()); setShown(true); }}>{T('intro.make')}</button></p>;
  return (
    <section class="intro">
      <h2>{T('intro.title')}</h2>
      <p class="muted">{T('intro.note')}</p>
      <label for="intro" class="sr">{T('intro.title')}</label>
      <textarea id="intro" rows={8} value={text} onInput={(e) => { const v = (e.target as HTMLTextAreaElement).value; setText(v); setCopied(false); patch({ intro: { ...getState().intro, [o.id]: v } }); }} />
      <p>
        <button class={`btn ${copied ? 'is-success' : ''}`} onClick={async () => { if (await copyText(text)) setCopied(true); }}>{copied ? `✓ ${T('common.copied')}` : T('common.copy')}</button>
        <button class="btn btn-ghost" onClick={() => { setText(build()); patch({ intro: { ...getState().intro, [o.id]: build() } }); setCopied(false); }}>{T('intro.rebuild')}</button>
      </p>
    </section>
  );
}
