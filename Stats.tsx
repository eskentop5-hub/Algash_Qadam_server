// «Возможности в цифрах». Строится только из записей каталога. Столбцы подписаны числами,
// под ними таблица с теми же числами (для скринридера и печати). Процентов и трендов нет:
// снимков каталога за разные даты приложение пока не хранит.
import { catalogStats, EV_GROUPS, type EvGroup } from '../../shared/stats';
import { STAGES } from '../../shared/types';
import { regionById } from '../../shared/regions';
import { fmtDate } from '../format';
import { useStore } from '../store';
import { Banner, useT, type Ctx } from './components';

interface Row { key: string; label: string; parts: { cls: string; n: number; name: string }[] }

export function Bars({ rows, caption }: { rows: Row[]; caption: string }) {
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((a, p) => a + p.n, 0)));
  return (
    <div class="bars" aria-hidden="true" data-caption={caption}>
      {rows.map((r) => {
        const sum = r.parts.reduce((a, p) => a + p.n, 0);
        return (
          <div class="bars-row" key={r.key}>
            <span class="bars-label">{r.label}</span>
            <span class="bars-track">
              {r.parts.filter((p) => p.n > 0).map((p) => (
                <span key={p.cls} class={`bars-seg ${p.cls}`} style={{ width: `${(p.n / max) * 100}%` }} title={`${p.name}: ${p.n}`} />
              ))}
            </span>
            <span class="bars-n">{sum}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Legend({ items }: { items: { cls: string; name: string }[] }) {
  return (
    <ul class="legend" aria-hidden="true">
      {items.map((i) => <li key={i.cls}><span class={`legend-sw ${i.cls}`} />{i.name}</li>)}
    </ul>
  );
}

export function Stats({ ctx }: { ctx: Ctx }) {
  const T = useT();
  const s = useStore();
  if (ctx.loading) return <p>{T('common.loading')}</p>;
  if (!ctx.catalog) return <Banner kind="error">{T('err.network')}</Banner>;

  const st = catalogStats(ctx.catalog, new Date(), ctx.srv?.outdated ?? []);
  const evName = (g: EvGroup) => T(`stats.ev.${g}`);
  const head = (
    <>
      <p><a href="#/">← {T('nav.home')}</a></p>
      <h1>{T('stats.title')}</h1>
      <p class="lead">{T('stats.lead')}</p>
    </>
  );
  const updated = (
    <section class="stats-meta">
      <h2>{T('stats.updates')}</h2>
      <ul class="plain">
        <li>{T('stats.built', { date: fmtDate(st.generatedAt, s.lang) })}</li>
        <li>{st.syncLastSuccess ? T('stats.sync_ok', { date: fmtDate(st.syncLastSuccess, s.lang) }) : T('stats.sync_never')}</li>
        <li>{T('stats.auto_sources', { n: st.autoSources })}</li>
      </ul>
    </section>
  );
  const coverage = (
    <section class="chart" aria-labelledby="coverage-title">
      <h2 id="coverage-title">{T('stats.coverage')}</h2>
      <p class="muted small">{T('stats.coverage.note')}</p>
      <details>
        <summary>{T('stats.coverage.open', { n: st.byRegion.length })}</summary>
        <div class="table-scroll"><table class="stats-table">
          <thead><tr><th scope="col">{T('stats.col.region')}</th>{EV_GROUPS.map((g) => <th scope="col" key={g}>{evName(g)}</th>)}</tr></thead>
          <tbody>
            {st.byRegion.map((r) => <tr key={r.id}><th scope="row">{regionById(r.id)?.name[s.lang] ?? r.id}</th>{EV_GROUPS.map((g) => <td key={g}>{r.byEvidence[g]}</td>)}</tr>)}
            <tr><th scope="row">{T('stats.coverage.online')}</th>{EV_GROUPS.map((g) => <td key={g}>{st.onlineByEvidence[g]}</td>)}</tr>
          </tbody>
        </table></div>
      </details>
    </section>
  );

  if (st.total === 0) {
    return (
      <section>
        {head}
        <Banner kind="info"><strong>{T('stats.empty.title')}</strong><br />{T('stats.empty.body')}</Banner>
        {coverage}
        {updated}
      </section>
    );
  }

  const stageRows: Row[] = STAGES.map((sg) => ({
    key: sg, label: T(`stage.${sg}`),
    parts: EV_GROUPS.map((g) => ({ cls: `ev-${g}`, n: st.byStage[sg][g], name: evName(g) })),
  }));
  const interestRows: Row[] = st.byInterest.map((r) => ({
    key: r.interest, label: T(`interest.${r.interest}`),
    parts: [
      { cls: 'sc-local', n: r.local, name: T('scope.local') },
      { cls: 'sc-out', n: r.out_of_region, name: T('scope.out_of_region') },
    ],
  }));

  return (
    <section>
      {head}
      <p class="stats-total">
        <b>{T('stats.total', { n: st.total })}</b><br />
        {EV_GROUPS.map((g) => `${evName(g)}: ${st.byEvidence[g]}`).join(' · ')}
      </p>
      {st.byEvidence.confirmed + st.byEvidence.public_source === 0 && <Banner kind="warn">{T('stats.all_pending')}</Banner>}

      <section class="chart">
        <h2 id="ch-stage">{T('stats.by_stage')}</h2>
        <Legend items={EV_GROUPS.map((g) => ({ cls: `ev-${g}`, name: evName(g) }))} />
        <Bars rows={stageRows} caption={T('stats.by_stage')} />
        <table class="stats-table" aria-labelledby="ch-stage">
          <thead><tr><th scope="col">{T('stats.col.stage')}</th>{EV_GROUPS.map((g) => <th scope="col" key={g}><span aria-hidden="true">{T(`stats.short.${g}`)}</span><span class="sr">{evName(g)}</span></th>)}</tr></thead>
          <tbody>{STAGES.map((sg) => (
            <tr key={sg}><th scope="row">{T(`stage.${sg}`)}</th>{EV_GROUPS.map((g) => <td key={g}>{st.byStage[sg][g]}</td>)}</tr>
          ))}</tbody>
        </table>
      </section>

      <section class="chart">
        <h2 id="ch-int">{T('stats.by_interest')}</h2>
        <Legend items={[{ cls: 'sc-local', name: T('scope.local') }, { cls: 'sc-out', name: T('scope.out_of_region') }]} />
        <Bars rows={interestRows} caption={T('stats.by_interest')} />
        <table class="stats-table" aria-labelledby="ch-int">
          <thead><tr><th scope="col">{T('stats.col.interest')}</th><th scope="col">{T('scope.local')}</th><th scope="col">{T('scope.out_of_region')}</th></tr></thead>
          <tbody>{st.byInterest.map((r) => (
            <tr key={r.interest}><th scope="row">{T(`interest.${r.interest}`)}</th><td>{r.local}</td><td>{r.out_of_region}</td></tr>
          ))}</tbody>
        </table>
      </section>

      <section>
        <h2>{T('stats.gaps')}</h2>
        <ul class="plain">
          <li>{T('stats.gaps.reviewed')}: <b>{st.stagesWithoutReviewed.length ? st.stagesWithoutReviewed.map((x) => T(`stage.${x}`)).join(', ') : T('stats.none')}</b></li>
          <li>{T('stats.gaps.confirmed')}: <b>{st.stagesWithoutConfirmed.length ? st.stagesWithoutConfirmed.map((x) => T(`stage.${x}`)).join(', ') : T('stats.none')}</b></li>
          {st.flagged > 0 && <li>{T('stats.flagged', { n: st.flagged })}</li>}
        </ul>
      </section>

      {coverage}
      {updated}
      <p class="muted small">{T('stats.note')}</p>
    </section>
  );
}
