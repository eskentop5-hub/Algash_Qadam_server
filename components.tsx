import type { ComponentChildren } from 'preact';
import { t } from '../i18n';
import { getState, useStore } from '../store';
import type { Catalog, EvidenceLevel, Opportunity, ReqStatus } from '../../shared/types';
import type { Match } from '../../shared/matching';
import { nextSlot } from '../../shared/matching';
import { skillById } from '../../shared/skills';
import { regionById } from '../../shared/regions';
import { fmtDate, fmtSlot, fmtGrades } from '../format';
import type { ServerState } from '../api';

// Хук перевода: перерисовывает компонент при смене языка.
export function useT() {
  const s = useStore();
  return (key: string, params?: Record<string, string | number>) => t(s.lang, key, params);
}

export interface Ctx {
  catalog: Catalog | null;     // null: ещё не загружен или недоступен
  fromCache: boolean;
  srv: ServerState | null;     // состояние сервера (подключённые организации, устаревшие карточки)
  loading: boolean;
  reload: () => void;
}

// Иконка + слово + цвет: смысл не держится только на цвете.
const EV_ICON: Record<EvidenceLevel, string> = { confirmed: '✓', public_source: '↗', unverified: '?' };
export function EvidenceChip({ level }: { level: EvidenceLevel }) {
  const T = useT();
  return <span class={`chip ev-${level}`}><span aria-hidden="true">{EV_ICON[level]}</span> {T(`evidence.${level}`)}</span>;
}

const ST_ICON: Record<ReqStatus, string> = {
  submitted: '…', seen: '👁', confirmed: '✓', proposed_other: '⇄', declined: '✕', expired: '⌛', attended: '★', no_show: '–', withdrawn: '↩',
};
export function StatusBadge({ status }: { status: ReqStatus }) {
  const T = useT();
  const tone = status === 'confirmed' || status === 'attended' ? 'ok' : status === 'declined' || status === 'expired' || status === 'no_show' || status === 'withdrawn' ? 'bad' : 'wait';
  return <span class={`badge st-${tone}`}><span aria-hidden="true">{ST_ICON[status]}</span> {T(`status.${status}`)}</span>;
}

export function Banner({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'error' | 'ok'; children: ComponentChildren }) {
  return <div class={`banner b-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

// Следующий шаг: из записи, иначе стандартный по формату.
export function nextStepText(o: Opportunity, T: ReturnType<typeof useT>): string {
  return o.next_step?.[getState().lang] ?? T(`next.${o.kind}`);
}

export function title(o: Opportunity): string { return o.title[getState().lang]; }
export function summary(o: Opportunity): string { return o.summary[getState().lang]; }

export function whenText(o: Opportunity, now: Date, T: ReturnType<typeof useT>): string {
  if (o.on_request) return T('card.on_request');
  const s = nextSlot(o, now);
  return s ? T('card.next', { when: fmtSlot(s.start, s.end, getState().lang) }) : '';
}

export function reasonText(r: { key: string; params?: Record<string, string | number> }, T: ReturnType<typeof useT>): string {
  if (r.key === 'reason.interest') {
    const list = String(r.params?.list ?? '').split(',').filter(Boolean).map((i) => T(`interest.${i}`)).join(', ');
    return T(r.key, { list });
  }
  if (r.key === 'reason.skill') {
    const list = String(r.params?.list ?? '').split(',').filter(Boolean).map((i) => skillById(i)?.name[getState().lang] ?? i).join(', ');
    return T(r.key, { list });
  }
  return T(r.key, r.params);
}

export function srcHost(url?: string): string {
  if (!url) return '';
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function costLabel(o: Opportunity, T: ReturnType<typeof useT>): string {
  if (o.cost.kind === 'unknown') return T('card.cost_unknown');
  return `${T(`cost.${o.cost.kind}`)}${o.cost.note ? ` · ${o.cost.note[getState().lang]}` : ''}`;
}

// Настоящее фото только с источником и правом использования (проверяет сборка каталога).
// Иначе цветная обложка с названием направления: это явно не фотография.
export function Cover({ o }: { o: Opportunity }) {
  const T = useT();
  const lang = getState().lang;
  if (o.photo) {
    return (
      <figure class="photo">
        <img src={`/photos/${o.photo.file}`} alt={o.photo.alt[lang]} loading="lazy" decoding="async" width={640} height={360} />
        <figcaption class="small muted">{T('card.photo_credit', { who: o.photo.attribution })} · <a href={o.photo.source_url} target="_blank" rel="noopener noreferrer">{srcHost(o.photo.source_url)}</a></figcaption>
      </figure>
    );
  }
  const main = o.interests[0];
  return (
    <div class={`cover cover-${main}`} aria-hidden="true">
      <span class="cover-kind">{T(`kind.${o.kind}`)}</span>
      <span class="cover-cat">{T(`interest.${main}`)}</span>
    </div>
  );
}

export function FlagNote({ o }: { o: Opportunity }) {
  const T = useT();
  if (!o.flags?.length) return null;
  return <p class="flag small" role="note">⚠ {o.flags.map((f) => T(`flag.${f}`)).join(' ')}</p>;
}

export function OppCard({ m, now }: { m: Match; now: Date }) {
  const T = useT();
  const o = m.item;
  const lang = getState().lang;
  const pending = o.evidence.review === 'pending';
  const host = srcHost(o.evidence.source_url);
  const when = whenText(o, now, T);
  const reach = o.geography?.reach ?? (o.scope === 'local' ? 'region' : 'other_regions');
  const where = reach === 'online' ? T('list.reach.online') : `${o.locality[lang]}${o.region ? ` · ${regionById(o.region)?.name[lang] ?? ''}` : ''}`;
  return (
    <article class={`card opp ${pending ? 'is-pending' : ''}`}>
      <Cover o={o} />
      <div class="opp-body">
        <p class="opp-org">{o.org.name}</p>
        <h3><a href={`#/opp/${o.id}`}>{title(o)}</a></h3>
        <p class="opp-what">{o.what_you_do[lang]}</p>
        <dl class="facts">
          <dt>{T('card.f.who')}</dt><dd>{fmtGrades(o.grades, (n) => T('intake.grade_n', { n }))}{o.group_only ? ` · ${T('detail.group')}` : ''}</dd>
          {o.eligibility_note && <><dt>{T('card.f.eligibility')}</dt><dd>{o.eligibility_note[lang]}</dd></>}
          <dt>{T('card.f.format')}</dt><dd>{T(`kind.${o.kind}`)} · {o.languages.map((l) => T(`lang.${l}`)).join(', ')}</dd>
          <dt>{T('card.f.where')}</dt><dd>{where}{when ? ` · ${when}` : ''}</dd>
          {m.distanceKm != null && <><dt>{T('card.f.distance')}</dt><dd>{T('card.distance_straight', { km: m.distanceKm.toFixed(1).replace('.', ',') })}</dd></>}
          {m.distanceKm != null && <><dt>{T('card.f.coord')}</dt><dd>{o.geography?.coordinate_source ?? T('card.no_coord_source')}</dd></>}
          <dt>{T('card.f.cost')}</dt><dd>{costLabel(o, T)}</dd>
          <dt>{T('card.f.checked')}</dt>
          <dd>
            {pending ? <span class="chip ev-pending"><span aria-hidden="true">…</span> {T('evidence.pending')}</span> : <EvidenceChip level={o.evidence.level} />}
            {' '}<span class="muted small">{pending ? T('card.found', { date: fmtDate(o.evidence.verified_at, lang) }) : T('card.verified', { date: fmtDate(o.evidence.verified_at, lang) })}</span>
          </dd>
          <dt>{T('card.f.source')}</dt>
          <dd>{o.evidence.source_url ? <a href={o.evidence.source_url} target="_blank" rel="noopener noreferrer">{host} ↗</a> : <span class="muted">{T('pass.unknown')}</span>}
            {o.evidence.source_kind === 'media' && <span class="muted small"> · {T('card.media')}</span>}</dd>
          <dt>{T('card.f.contact')}</dt>
          <dd>{o.contact_channel ? <><a href={o.contact_channel.kind === 'email' ? `mailto:${o.contact_channel.value}` : o.contact_channel.kind === 'phone' ? `tel:${o.contact_channel.value}` : o.contact_channel.value} target={o.contact_channel.kind === 'website' || o.contact_channel.kind === 'form' ? '_blank' : undefined} rel="noopener noreferrer">{o.contact_channel.value}</a> · {T(`channel.${o.contact_channel.basis}`)}</> : <span class="muted">{T('card.no_contact')}</span>}</dd>
        </dl>
        <FlagNote o={o} />
        {!pending && m.reasons.length > 0 && (
          <ul class="reasons">{m.reasons.slice(0, 2).map((r) => <li key={r.key}>{reasonText(r, T)}</li>)}</ul>
        )}
        <a class={`btn ${pending ? 'btn-ghost' : 'btn-primary'} btn-block-sm`} href={`#/opp/${o.id}`}>{pending ? T('card.open_pending') : T('card.next_step')}</a>
      </div>
    </article>
  );
}

export function Tabs({ active }: { active: 'list' | 'route' | 'compare' }) {
  const T = useT();
  const tab = (id: 'list' | 'route' | 'compare', label: string) => (
    <a href={`#/${id}`} class={active === id ? 'tab on' : 'tab'} aria-current={active === id ? 'page' : undefined}>{label}</a>
  );
  return <nav class="tabs" aria-label="sections">{tab('list', T('nav.list'))}{tab('route', T('nav.route'))}{tab('compare', T('nav.compare'))}</nav>;
}

export function errText(code: string, T: ReturnType<typeof useT>): string {
  const map: Record<string, string> = {
    network: 'err.network', slot_full: 'err.slot_full', closed: 'err.closed', org_not_connected: 'err.org_not_connected',
    rate_limited: 'err.rate_limited', message_required: 'err.message_required', bad_slot: 'err.bad_slot',
  };
  if (code.startsWith('transition_not_allowed')) return T('err.transition');
  return T(map[code] ?? 'err.generic');
}
