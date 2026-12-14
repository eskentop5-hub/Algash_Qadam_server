import { useState } from 'preact/hooks';
import { matchOpportunities } from '../../shared/matching';
import type { Goal, Reach, Scope, Stage } from '../../shared/types';
import { api } from '../api';
import { getState, mySkills, patch, useStore } from '../store';
import { Banner, OppCard, Tabs, useT, type Ctx } from './components';

const STAGE_BY_GOAL: Record<Goal, Stage> = { know: 'learn', try: 'try', talk: 'try' };

export function List({ ctx }: { ctx: Ctx }) {
  const T = useT();
  const s = useStore();
  const [chosen, setReach] = useState<Reach | null>(null);
  const [radius, setRadius] = useState<25 | 50 | 100>(50);
  const [asked, setAsked] = useState(false);
  const p = s.profile;

  if (!p) return <Banner>{T('intake.title')} <a href="#/intake">→</a></Banner>;
  if (ctx.loading) return <p>{T('common.loading')}</p>;
  if (!ctx.catalog) {
    return <Banner kind="error">{T('err.network')} <button class="btn" onClick={ctx.reload}>{T('common.retry')}</button></Banner>;
  }

  const now = new Date();
  const place = s.place ? { katoCode: s.place.katoCode, districtCode: s.place.districtCode, region: s.place.region, lat: s.place.lat, lon: s.place.lon } : undefined;
  const hidden0 = new Set(ctx.srv?.outdated ?? []);
  const reviewed0 = ctx.catalog.items.filter((i) => !hidden0.has(i.id) && i.evidence.review !== 'pending');
  // если проверенных записей нет совсем, охват подбираем по кандидатам «ждёт проверки», чтобы их было видно
  const pool0 = reviewed0.length ? reviewed0 : ctx.catalog.items.filter((i) => !hidden0.has(i.id));
  // Пока школьник сам не выбрал охват: самый узкий охват, где есть хоть одна подтверждённая возможность.
  // Так ученик из села не видит пустой экран, если рядом ничего нет, а в области есть.
  const autoReach: Reach = !place ? 'place' : (['place', 'nearby', 'district', 'region', 'online'] as Reach[]).find((r) =>
    matchOpportunities({ ...p, lang: s.lang }, pool0, now, { reach: r, place, radiusKm: radius, skills: mySkills(), anyLanguage: reviewed0.length ? s.anyLang : true, includeUnverified: !reviewed0.length }).length > 0) ?? 'place';
  const reach: Reach = chosen ?? autoReach;
  const widened = !chosen && reach !== 'place' && !!place;
  const gapScope: Scope = reach === 'online' || reach === 'other_regions' ? 'out_of_region' : 'local';
  const hidden = new Set(ctx.srv?.outdated ?? []);
  const items = ctx.catalog.items.filter((i) => !hidden.has(i.id));
  const pool = items.filter((i) => i.evidence.review !== 'pending');
  const pendPool = items.filter((i) => i.evidence.review === 'pending');
  const matchingOptions = { reach, place, radiusKm: radius, skills: mySkills() };
  const pend = place ? matchOpportunities({ ...p, lang: s.lang }, pendPool, now, { ...matchingOptions, anyLanguage: true, includeUnverified: true }) : [];
  const reviewedTotal = ctx.catalog.items.filter((i) => i.evidence.review !== 'pending').length;
  const connected = ctx.srv?.connected_orgs; // null: сервер недоступен, не фильтруем
  const all = place ? matchOpportunities({ ...p, lang: s.lang }, pool, now, { ...matchingOptions, anyLanguage: s.anyLang }) : [];
  const matches = connected ? all.filter((m) => connected.includes(m.item.org.id)) : all;
  const unconnected = connected ? all.filter((m) => !connected.includes(m.item.org.id)) : [];
  const top = matches.slice(0, 3);
  const rest = matches.slice(3);

  // сигнал «здесь предложения нет»: анонимный счётчик, по одному разу на интерес/этап/область
  const ask = async () => {
    const stage = STAGE_BY_GOAL[p.goal];
    const fresh = p.interests.filter((i) => !getState().gapSent.includes(`${i}:${stage}:${gapScope}:${reach}`));
    patch({ gapSent: [...getState().gapSent, ...fresh.map((i) => `${i}:${stage}:${gapScope}:${reach}`)] });
    await Promise.all(fresh.map((i) => api.gap(i, stage, gapScope).catch(() => null)));
    setAsked(true);
  };

  return (
    <section>
      <Tabs active="list" />
      <h1>{T('list.title')}</h1>
      <p class="chips">
        {T('intake.grade_n', { n: p.grade })} · {p.interests.map((i) => T(`interest.${i}`)).join(', ')}
        {' '}<a href="#/intake">{T('list.change')}</a>
      </p>

      <div class="seg reach-filters" role="group" aria-label={T('list.reach.label')}>
        {(['place', 'nearby', 'district', 'region', 'online', 'other_regions'] as Reach[]).map((r) => (
          <button key={r} class={reach === r ? 'on' : ''} aria-pressed={reach === r} onClick={() => setReach(r)}>{T(`list.reach.${r}`)}</button>
        ))}
      </div>
      {reach === 'nearby' && <div class="row wrap align-center"><label for="radius">{T('list.radius')}</label><select id="radius" value={radius} onChange={(e) => setRadius(Number((e.target as HTMLSelectElement).value) as 25 | 50 | 100)}>{[25, 50, 100].map((r) => <option key={r} value={r}>{r} {T('common.km')}</option>)}</select><span class="muted small">{T('list.straight_line')}</span></div>}
      {widened && <Banner kind="info">{T('list.widened', { reach: T(`list.reach.${reach}`) })}</Banner>}
      {!s.place && <Banner kind="warn">{T('flow.need_place')} <a href="#/place">→</a></Banner>}
      {reach === 'district' && !s.place?.districtCode && <Banner kind="warn">{T('list.select_district')} <a href="#/place">{T('place.title')}</a></Banner>}
      {reach === 'nearby' && (s.place?.lat == null || s.place?.lon == null) && <Banner kind="warn">{T('list.need_coords')}</Banner>}

      {ctx.fromCache && <Banner kind="warn">{T('common.offline')} {T('common.cached', { date: ctx.catalog.generated_at.slice(0, 10) })}</Banner>}

      {reviewedTotal === 0 ? (
        <Banner kind="info">
          <strong>{T('list.empty.title')}</strong>
          <br />{T('list.empty.body')}
          {pend.length === 0 && <><br /><code>{T('list.empty.todo')}</code></>}
        </Banner>
      ) : matches.length === 0 && unconnected.length === 0 ? (
        <div class="gap">
          <h2>{T('list.none.title')}</h2>
          <p>{T('list.none.body')}</p>
          {!s.anyLang && <button class="btn btn-ghost" onClick={() => patch({ anyLang: true })}>{T('list.any_lang')}</button>}
          {asked ? <Banner kind="ok">{T('list.asked')}</Banner>
            : <button class="btn btn-primary" onClick={ask}>{T('list.ask')}</button>}
        </div>
      ) : (
        <>
          {matches.length > 0 ? (
            <>
              <p class="muted">{T('list.top', { n: top.length })}
                {!s.anyLang && <> · <button class="link" onClick={() => patch({ anyLang: true })}>{T('list.any_lang')}</button></>}
              </p>
              {top.map((m) => <OppCard key={m.item.id} m={m} now={now} />)}
              {rest.length > 0 && (
                <details>
                  <summary>{T('list.more', { n: rest.length })}</summary>
                  {rest.map((m) => <OppCard key={m.item.id} m={m} now={now} />)}
                </details>
              )}
            </>
          ) : (
            <div class="gap"><h2>{T('list.none_connected.title')}</h2><p>{T('list.none_connected.body')}</p></div>
          )}
          {unconnected.length > 0 && (
            <details>
              <summary>{T('list.unconnected', { n: unconnected.length })}</summary>
              <p class="muted small">{T('list.unconnected.note')}</p>
              {unconnected.map((m) => <OppCard key={m.item.id} m={m} now={now} />)}
            </details>
          )}
        </>
      )}

      {pend.length > 0 && (
        <section class="pending-block" aria-labelledby="pend-h">
          <h2 id="pend-h">{T('list.pending.title', { n: pend.length })}</h2>
          <p class="muted">{T('list.pending.body')}</p>
          {pend.slice(0, 3).map((m) => <OppCard key={m.item.id} m={m} now={now} />)}
          {pend.length > 3 && (
            <details><summary>{T('list.more', { n: pend.length - 3 })}</summary>
              {pend.slice(3).map((m) => <OppCard key={m.item.id} m={m} now={now} />)}
            </details>
          )}
        </section>
      )}
      <p class="small"><a href="#/stats">{T('stats.link')}</a></p>
    </section>
  );
}
