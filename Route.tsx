import { useState } from 'preact/hooks';
import { buildRoute, type RouteNode } from '../../shared/gaps';
import type { Scope } from '../../shared/types';
import { api } from '../api';
import { fmtSlot } from '../format';
import { nextSlot } from '../../shared/matching';
import { getState, patch, useStore, type State } from '../store';
import { PathChain } from './Passport';
import { Banner, EvidenceChip, Tabs, title, useT, type Ctx } from './components';

// Маркер этапа в SVG: галочка для проверенного, вопрос на пунктире для пробела.
function Marker({ gap }: { gap: boolean }) {
  return (
    <svg class="marker" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      {gap
        ? <><circle cx="12" cy="12" r="10" fill="none" stroke="#6B7280" stroke-width="2" stroke-dasharray="3 3" /><text x="12" y="17" text-anchor="middle" font-size="14" fill="#374151">?</text></>
        : <><circle cx="12" cy="12" r="10" fill="#0B6E5B" /><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></>}
    </svg>
  );
}

function Node({ n, scope, interests, next }: { n: RouteNode; scope: Scope; interests: string[]; next?: boolean }) {
  const T = useT();
  const s = useStore();
  const [sent, setSent] = useState(false);
  const now = new Date();

  const ask = async () => {
    const fresh = interests.filter((i) => !getState().gapSent.includes(`${i}:${n.stage}:${scope}`));
    patch({ gapSent: [...getState().gapSent, ...fresh.map((i) => `${i}:${n.stage}:${scope}`)] });
    await Promise.all(fresh.map((i) => api.gap(i, n.stage, scope).catch(() => null)));
    setSent(true);
  };

  const best = n.best?.item;
  const slot = best ? nextSlot(best, now) : undefined;
  return (
    <li class={`node ${n.gap ? 'is-gap' : ''} ${next ? 'is-next' : ''}`} aria-current={next ? 'step' : undefined}>
      <Marker gap={!!n.gap} />
      <div class="node-body">
        {next && <p class="next-badge">{T('route.next_here')}</p>}
        <h3>{T(`stage.${n.stage}`)}</h3>
        {best ? (
          <>
            <p><a href={`#/opp/${best.id}`}>{title(best)}</a></p>
            <p class="muted">{best.org.name}{slot ? ` · ${fmtSlot(slot.start, slot.end, s.lang)}` : ''}</p>
            <p><EvidenceChip level={best.evidence.level} /></p>
            {n.more > 0 && <p class="muted">{T('route.more', { n: n.more })}</p>}
          </>
        ) : (
          <>
            <p><strong>{T('list.none.title')}.</strong> {T(`route.gap.${n.gap}`)}</p>
            {sent || interests.every((i) => s.gapSent.includes(`${i}:${n.stage}:${scope}`))
              ? <Banner kind="ok">{T('list.asked')}</Banner>
              : <button class="btn btn-ghost" onClick={ask}>{T('list.ask')}</button>}
          </>
        )}
      </div>
    </li>
  );
}

export function RouteView({ ctx, scope }: { ctx: Ctx; scope: Scope }) {
  const s = useStore();
  const T = useT();
  if (!s.profile || !ctx.catalog) return null;
  const hidden = new Set(ctx.srv?.outdated ?? []);
  const items = ctx.catalog.items.filter((i) => !hidden.has(i.id));
  const nodes = buildRoute({ ...s.profile, lang: s.lang }, items, new Date(), scope);
  const first = nodes.find((n) => n.best);
  const fi = first?.best ? (first.best.item.interests.find((i) => s.profile!.interests.includes(i)) ?? first.best.item.interests[0]) : null;
  return <>{scope === 'local' && first?.best && fi && <><h2>{T('route.chain')}</h2><PathChain o={first.best.item} interest={fi} /></>}<ol class="route">{nodes.map((n) => <Node key={n.stage} n={n} scope={scope} interests={s.profile!.interests} next={n === first} />)}</ol></>;
}

// Не компонент, а обычная функция: возвращает сообщение, если показывать маршрут рано или нечего.
function gateMessage(ctx: Ctx, s: State, T: ReturnType<typeof useT>) {
  if (!s.profile) return <Banner><a href="#/intake">{T('intake.title')} →</a></Banner>;
  if (ctx.loading) return <p>{T('common.loading')}</p>;
  if (!ctx.catalog) return <Banner kind="error">{T('err.network')} <button class="btn" onClick={ctx.reload}>{T('common.retry')}</button></Banner>;
  if (ctx.catalog.items.length === 0) return <Banner><strong>{T('list.empty.title')}</strong><br />{T('list.empty.body')}<br /><code>{T('list.empty.todo')}</code></Banner>;
  return null;
}

export function RouteScreen({ ctx }: { ctx: Ctx }) {
  const T = useT();
  const s = useStore();
  const [scope, setScope] = useState<Scope>('local');
  const gate = gateMessage(ctx, s, T);
  return (
    <section>
      <Tabs active="route" />
      <h1>{T('route.title')}</h1>
      <p class="muted">{T('route.lead')}</p>
      <div class="seg" role="group" aria-label="scope">
        {(['local', 'out_of_region'] as Scope[]).map((sc) => (
          <button key={sc} class={scope === sc ? 'on' : ''} aria-pressed={scope === sc} onClick={() => setScope(sc)}>{T(`scope.${sc}`)}</button>
        ))}
      </div>
      {gate ?? <RouteView ctx={ctx} scope={scope} />}
    </section>
  );
}

export function CompareScreen({ ctx }: { ctx: Ctx }) {
  const T = useT();
  const s = useStore();
  const gate = gateMessage(ctx, s, T);
  return (
    <section>
      <Tabs active="compare" />
      <h1>{T('nav.compare')}: {T('scope.local')} / {T('scope.out_of_region')}</h1>
      <Banner>{T('route.compare.note')}</Banner>
      {gate ?? (
        <div class="two">
          <div><h2>{T('scope.local')}</h2><RouteView ctx={ctx} scope="local" /></div>
          <div><h2>{T('scope.out_of_region')}</h2><RouteView ctx={ctx} scope="out_of_region" /></div>
        </div>
      )}
    </section>
  );
}
