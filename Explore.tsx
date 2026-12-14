// Шаг 4. Экран делится на две части. Слева: краткий анализ, зарплаты в сравнении со столицей, миграция,
// сценарий на 10 лет (арифметика по официальным числам, не прогноз) и типичный путь. Справа: карта и организации
// из OpenStreetMap рядом с выбранным местом, плюс записи каталога команды для этого региона.
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { askMessage, kzMobile, replyLine } from '../../../shared/ask';
import { api } from '../../api';
import { copyText, shareText } from '../../native';
import { directionById } from '../../../shared/directions';
import { regionById } from '../../../shared/regions';
import { distanceKm, findOrgs, locatePlace, withLocated, type Org } from '../../geo';
import { hasContacts } from '../../../shared/osm';
import { fmtDate } from '../../format';
import { fmtKzt, fmtNum, loadStats, wageOf, type Stats } from '../../statsData';
import { getState, patch, placeName, useStore } from '../../store';
import { Banner, useT, type Ctx } from '../components';
import { reasonLine } from './Analysis';
import { Steps } from './Steps';

const OrgMap = lazy(() => import('./OrgMap'));
const dec = (n: number) => String(n).replace('.', ',');
const d1 = (n: number) => dec(Math.round(n * 10) / 10);

function Bar({ label, value, max, cls }: { label: string; value: number; max: number; cls: string }) {
  return (
    <div class="bars-row">
      <span class="bars-label">{label}</span>
      <span class="bars-track"><span class={`bars-seg ${cls}`} style={{ width: `${(value / max) * 100}%` }} /></span>
      <span class="bars-n wide">{fmtKzt(value)}</span>
    </div>
  );
}

export function Explore({ ctx, id }: { ctx: Ctx; id: string }) {
  const T = useT();
  const s = useStore();
  const [stats, setStats] = useState<Stats | null>(null);
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [orgAt, setOrgAt] = useState<string>('');
  const [orgErr, setOrgErr] = useState('');
  const [radius, setRadius] = useState((s.place?.pop ?? 0) > 50000 ? 15000 : 10000);
  const [busy, setBusy] = useState(false);
  const [showMap, setShowMap] = useState(!s.lite);
  const [sel, setSel] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [via, setVia] = useState<'server' | 'direct' | 'phone' | ''>('');
  const [onlyContacts, setOnlyContacts] = useState(false);
  const dir = directionById(id);
  // Своих координат у большинства сёл нет (КАТО без координат). Тогда честно берём областной центр и пишем об этом.
  const own = s.place?.lat != null && s.place?.lon != null ? { lat: s.place.lat, lon: s.place.lon } : null;
  const capital = s.place ? regionById(s.place.region)?.capital : undefined;
  const point = own ?? (capital ? { lat: capital.lat, lon: capital.lon } : null);
  const approx = !own && !!point;

  useEffect(() => {
    const p0 = s.place;
    if (!p0?.katoCode || p0.lat != null || p0.located) return;
    const code = p0.katoCode;
    void locatePlace(code).then((l) => { const st = getState().place; if (st?.katoCode === code && st.lat == null) patch({ place: withLocated(st, l) }); });
  }, [s.place?.katoCode]);
  useEffect(() => { void loadStats().then(setStats); if (dir && s.direction !== dir.id) patch({ direction: dir.id }); }, [id]);
  useEffect(() => {
    if (!s.place || !dir || !point) { setOrgs(null); setOrgAt(''); setVia(''); setBusy(false); return; }
    setBusy(true); setOrgErr('');
    const origin = point;
    findOrgs(dir.id, dir.osm, origin.lat, origin.lon, radius)
      .then((r) => { setOrgs(r.orgs.sort((a, b) => distanceKm(origin, a) - distanceKm(origin, b))); setOrgAt(r.at); setVia(r.via); })
      .catch(() => { setOrgs(null); setOrgErr(T('ex.org_error')); })
      .finally(() => setBusy(false));
  }, [id, radius, tick, point?.lat, point?.lon]);

  if (!s.place) return <Banner>{T('flow.need_place')} <a href="#/place">→</a></Banner>;
  if (!dir) return <Banner kind="error">{T('detail.not_found')} <a href="#/analysis">←</a></Banner>;
  const reg = regionById(s.place.region)!;
  const res = s.analysis?.directions.find((d) => d.id === dir.id);
  const lang = s.lang;

  // ---- зарплаты и сценарий ----
  const w = stats ? wageOf(stats, reg.id) : undefined;
  const wa = stats ? wageOf(stats, 'astana') : undefined;
  const nat = stats?.datasets.wage_national?.values as { average: number; median: number } | undefined;
  const sectorVal = stats && dir.sector ? (stats.datasets.wage_sector?.values[dir.sector] as number | undefined) : undefined;
  const mig = stats?.datasets.migration_region?.values as Record<string, number> | undefined;
  const ds = stats?.datasets;
  let scenario: { y5r: number; y5a: number; y10r: number; y10a: number; close?: number } | null = null;
  if (w && wa) {
    const gr = w[1] / 100, ga = wa[1] / 100;
    const f = (x: number, g: number, n: number) => x * (1 + g) ** n;
    const close = gr > ga ? Math.log(wa[0] / w[0]) / Math.log((1 + gr) / (1 + ga)) : undefined;
    scenario = { y5r: f(w[0], gr, 5), y5a: f(wa[0], ga, 5), y10r: f(w[0], gr, 10), y10a: f(wa[0], ga, 10), close };
  }
  const max = Math.max(w?.[0] ?? 0, wa?.[0] ?? 0, nat?.average ?? 0, sectorVal ?? 0, 1);
  const regionItems = (ctx.catalog?.items ?? []).filter((o) => o.region === reg.id && o.interests.some((i) => dir.interests.includes(i)));
  const selected = orgs?.find((o) => o.id === sel);

  return (
    <section class="explore">
      <Steps at={4} />
      <h1>{dir.name[lang]} · {placeName(s.place, lang)}</h1>
      <p class="muted">{reg.name[lang]} · <a href="#/analysis">{T('ex.change_dir')}</a> · <a href="#/place">{T('ex.change_place')}</a></p>

      <div class="split">
        <div class="split-l">
          <section class="panel">
            <h2>{T('ex.why')}</h2>
            {res ? (
              <>
                {res.ai_explanation && <p class="ai-explanation"><b>{T('an.ai_explanation')}:</b> {res.ai_explanation}</p>}
                <ul class="reasons">{res.reasons.map((r) => <li key={r.key + JSON.stringify(r.params)}>{reasonLine(r, T)}</li>)}</ul>
              </>
            ) : <p class="muted">{T('ex.no_analysis')}</p>}
            {s.analysis && <p class="muted small">{s.analysis.engine === 'ai' ? T('an.engine_ai', { model: s.analysis.model ?? 'Claude' }) : T('an.engine_rules')}</p>}
          </section>

          <section class="panel">
            <h2>{T('ex.wages')}</h2>
            {!stats ? <p>{T('common.loading')}</p> : !w || !wa ? <p class="muted">{T('ex.no_wage')}</p> : (
              <>
                <div class="bars">
                  <Bar label={reg.name[lang]} value={w[0]} max={max} cls="sc-local" />
                  <Bar label={T('ex.astana')} value={wa[0]} max={max} cls="ev-public_source" />
                  {nat && <Bar label={T('ex.kz_avg')} value={nat.average} max={max} cls="ev-pending" />}
                  {sectorVal && <Bar label={T('ex.sector', { d: dir.name[lang] })} value={sectorVal} max={max} cls="ev-confirmed" />}
                </div>
                <p>{T('ex.ratio', { r: (wa[0] / w[0]).toFixed(2).replace('.', ','), reg: reg.name[lang] })}</p>
                <p class="small">{T('ex.growth', { gr: dec(w[1]), ga: dec(wa[1]), rr: dec(w[2]), ra: dec(wa[2]) })}</p>
                {nat && <p class="small muted">{T('ex.median', { m: fmtKzt(nat.median) })}</p>}
                {!dir.sector && <p class="small muted">{T('ex.no_sector')}</p>}
                {dir.sector && <p class="small muted">{T('ex.sector_note')}</p>}
                {ds?.wage_region && <p class="src small">{T('ex.src', { who: ds.wage_region.publisher, period: ds.wage_region.period ?? '', date: fmtDate(ds.wage_region.published ?? ds.wage_region.retrieved, lang) })} <a href={ds.wage_region.source_url ?? '#'} target="_blank" rel="noopener noreferrer">stat.gov.kz ↗</a>{ds.wage_region.next_publication && <> · {T('ex.next', { date: fmtDate(ds.wage_region.next_publication, lang) })}</>}</p>}
              </>
            )}
          </section>

          {scenario && w && wa && (
            <section class="panel">
              <h2>{T('ex.10y')}</h2>
              <p class="small">{T('ex.10y_how', { gr: dec(w[1]), ga: dec(wa[1]) })}</p>
              <table class="stats-table">
                <thead><tr><th scope="col">{T('ex.year')}</th><th scope="col">{reg.name[lang]}</th><th scope="col">{T('ex.astana')}</th></tr></thead>
                <tbody>
                  <tr><th scope="row">2026</th><td>{fmtKzt(w[0])}</td><td>{fmtKzt(wa[0])}</td></tr>
                  <tr><th scope="row">2031</th><td>{fmtKzt(scenario.y5r)}</td><td>{fmtKzt(scenario.y5a)}</td></tr>
                  <tr><th scope="row">2036</th><td>{fmtKzt(scenario.y10r)}</td><td>{fmtKzt(scenario.y10a)}</td></tr>
                </tbody>
              </table>
              <p class="small">{scenario.close != null ? T('ex.close_in', { n: Math.ceil(scenario.close) }) : T('ex.gap_grows')}</p>
              <Banner kind="warn">{T('ex.10y_warn', { rr: dec(w[2]) })}</Banner>
            </section>
          )}

          <section class="panel">
            <h2>{T('ex.migration')}</h2>
            {mig && mig[reg.id] != null ? <p>{T(mig[reg.id] >= 0 ? 'ex.mig_plus' : 'ex.mig_minus', { reg: reg.name[lang], n: fmtNum(Math.abs(mig[reg.id])) })}</p>
              : <p class="muted">{T('ex.mig_none', { reg: reg.name[lang] })}</p>}
            {mig?.astana != null && <p class="small">{T('ex.mig_astana', { n: fmtNum(mig.astana) })}</p>}
            {ds?.migration_region && <p class="src small">{ds.migration_region.publisher}, {ds.migration_region.period} · <a href={ds.migration_region.source_url ?? '#'} target="_blank" rel="noopener noreferrer">stat.gov.kz ↗</a>{ds.migration_region.secondary_note && <><br />{ds.migration_region.secondary_note}</>}</p>}
          </section>

          {ds?.rent_city && w && wa && (() => {
            type Rent = { city: { ru: string; kk: string }; r1: number; r2: number };
            const rv = ds.rent_city.values as unknown as Record<string, Rent | number>;
            const rc = rv[reg.id] as Rent | undefined;
            const ra = rv.astana as Rent | undefined;
            const growth = rv._rent_growth_pct as number;
            if (!rc || !ra) return null;
            const pct = (rc.r1 / w[0]) * 100;
            const pa = (ra.r1 / wa[0]) * 100;
            const p5 = pct * ((1 + growth / 100) / (1 + w[1] / 100)) ** 5;
            const rows = Object.entries(rv).filter(([k]) => !k.startsWith('_')).map(([k, v]) => ({ k, v: v as Rent, wage: wageOf(stats!, k)?.[0] ?? 0 })).sort((a, b) => a.v.r1 - b.v.r1);
            return (
              <section class="panel">
                <h2>{T('ex.cost')}</h2>
                <p>{T('ex.cost_now', { city: rc.city[lang], r1: fmtKzt(rc.r1), pct: d1(pct), reg: reg.name[lang], w: fmtKzt(w[0]), pa: d1(pa), ra: fmtKzt(ra.r1) })}</p>
                <p>{T('ex.cost_5y', { gw: dec(w[1]), gr: dec(growth), p5: d1(p5), pct: d1(pct) })}</p>
                <details>
                  <summary>{T('ex.cost_table')}</summary>
                  <table class="stats-table">
                    <thead><tr><th scope="col">{T('ex.cost_col_city')}</th><th scope="col">{T('ex.cost_col_r1')}</th><th scope="col">{T('ex.cost_col_r2')}</th><th scope="col">{T('ex.cost_col_pct')}</th></tr></thead>
                    <tbody>{rows.map(({ k, v, wage }) => <tr key={k}><th scope="row">{v.city[lang]}</th><td>{fmtKzt(v.r1)}</td><td>{fmtKzt(v.r2)}</td><td>{wage ? `${d1((v.r1 / wage) * 100)}%` : '—'}</td></tr>)}</tbody>
                  </table>
                </details>
                <p class="muted small">{T('ex.cost_note')}</p>
                <p class="src small">{T('ex.src', { who: ds.rent_city.publisher, period: ds.rent_city.period ?? '', date: fmtDate(ds.rent_city.published ?? ds.rent_city.retrieved, lang) })} <a href={ds.rent_city.source_url ?? '#'} target="_blank" rel="noopener noreferrer">nur.kz ↗</a></p>
              </section>
            );
          })()}

          {ds?.team_survey_2026_12 && reg.id === ds.team_survey_2026_12.region && (() => {
            const v = ds.team_survey_2026_12.values as { n: number; want_leave: { yes: number }; reasons: { career: number; programs: number; salary: number }; barriers: { time: number; info: number } };
            return (
              <section class="panel">
                <h2>{T('ex.survey')}</h2>
                <p>{T('ex.survey_line', { n: v.n, yes: v.want_leave.yes })}</p>
                <p>{T('ex.survey_line2', { n: v.n, career: v.reasons.career, prog: v.reasons.programs, sal: v.reasons.salary, time: v.barriers.time, info: v.barriers.info })}</p>
                <p class="muted small">{T('ex.survey_note')}</p>
                <p class="src small">{ds.team_survey_2026_12.publisher}, {ds.team_survey_2026_12.period}</p>
              </section>
            );
          })()}

          {ds?.ent_2026 && (() => {
            const v = ds.ent_2026.values as { applicants: number; passed_share: number; avg_score: number; max_score: number; kk_share: number; ru_share: number };
            return (
              <section class="panel">
                <h2>{T('ex.ent')}</h2>
                <p>{T('ex.ent_line1', { n: fmtNum(v.applicants / 1000), p: v.passed_share })}</p>
                <p>{T('ex.ent_line2', { avg: v.avg_score, max: v.max_score, kk: String(v.kk_share).replace('.', ','), ru: String(v.ru_share).replace('.', ',') })}</p>
                <p class="muted small">{T('ex.ent_note')}</p>
                <p class="src small">{T('ex.src', { who: ds.ent_2026.publisher, period: ds.ent_2026.period ?? '', date: fmtDate(ds.ent_2026.published ?? ds.ent_2026.retrieved, lang) })} <a href={ds.ent_2026.source_url ?? '#'} target="_blank" rel="noopener noreferrer">gov.kz ↗</a></p>
              </section>
            );
          })()}

          <section class="panel">
            <h2>{T('ex.path')}</h2>
            <ol class="path">{dir.path[lang].map((p) => <li key={p}>{p}</li>)}</ol>
            <p class="muted small">{T('ex.path_note')}</p>
          </section>
        </div>

        <div class="split-r">
          <section class="panel">
            <h2>{T('ex.map', { place: placeName(s.place, lang) })}</h2>
            {approx && capital && <Banner kind="info">{T('ex.approx_point', { city: capital[lang] })}</Banner>}
            {!point ? <Banner kind="warn">{T('place.no_coordinates')} {T('ex.no_geo_map')}</Banner> : showMap ? (
              <Suspense fallback={<div class="map map-ph">{T('common.loading')}</div>}>
                <OrgMap center={point} orgs={orgs ?? []} label={T('ex.map_label', { place: placeName(s.place, lang) })} unavailable={T('ex.map_unavailable')} onPick={setSel} />
              </Suspense>
            ) : <button class="btn btn-ghost btn-block-sm" onClick={() => setShowMap(true)}>{T('ex.show_map')}</button>}
            {point && <p class="src small">{T('ex.osm_attr')}{orgAt && <> · {T('ex.osm_at', { date: fmtDate(orgAt, lang) })}</>}{via && <> · {T(`ex.via.${via}`)}</>}</p>}
            {busy && <p aria-busy="true">{T('ex.org_loading')}</p>}
            {orgErr && <Banner kind="warn">{orgErr} <button class="btn btn-ghost" onClick={() => setTick((n) => n + 1)}>{T('common.retry')}</button></Banner>}
            {orgs && !busy && (
              <>
                <p><b>{T('ex.org_found', { n: orgs.length, km: Math.round(radius / 1000) })}</b></p>
                {orgs.length < 3 && radius < 40000 && <button class="btn btn-ghost btn-block-sm" onClick={() => setRadius(40000)}>{T('ex.wider')}</button>}
                {orgs.length === 0 && <Banner>{T('ex.org_none')}</Banner>}
                <label class="inline-check"><input type="checkbox" checked={onlyContacts} onChange={(e) => setOnlyContacts((e.target as HTMLInputElement).checked)} /> {T('ex.only_contacts', { n: orgs.filter(hasContacts).length })}</label>
                <ul class="orgs">
                  {orgs.filter((o) => !onlyContacts || hasContacts(o)).slice(0, 60).map((o) => <OrgItem key={o.id} o={o} on={o.id === sel} from={point!} place={placeName(s.place!, lang)} grade0={s.exams.grade} region={s.place!.region} dirId={dir.id} ask={(grade: number) => askMessage({ lang, grade, place: placeName(s.place!, lang), direction: dir.name[lang], org: o.name })} />)}
                </ul>
                {selected && <p class="small" role="status">{T('ex.selected', { name: selected.name })}</p>}
                <Banner>{T('ex.org_note')}</Banner>
              </>
            )}
          </section>

          <section class="panel">
            <h2>{T('ex.catalog')}</h2>
            {regionItems.length === 0 ? <p class="muted">{T('ex.catalog_none', { reg: reg.name[lang] })}</p> : (
              <ul class="plain">{regionItems.map((o) => (
                <li key={o.id}><a href={`#/opp/${o.id}`}>{o.title[lang]}</a> <span class="muted small">· {o.org.name} · {o.evidence.review === 'pending' ? T('evidence.pending') : T(`evidence.${o.evidence.level}`)}</span></li>
              ))}</ul>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}

// Карточка организации: только контакты из открытых данных, как они опубликованы. Плюс ссылка на поиск в 2ГИС.
function OrgItem({ o, on, from, place, ask: mk, grade0, region, dirId }: { o: Org; on: boolean; from: { lat: number; lon: number }; place: string; ask: (grade: number) => string; grade0?: number; region: string; dirId: string }) {
  const T = useT();
  const c = o.contacts;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [grade, setGrade] = useState(grade0 ?? 0);
  const st = useStore();
  const orgRef = /\/(node|way|relation)\/(\d+)/.exec(o.osmUrl);
  const ref = orgRef ? `${orgRef[1]}/${orgRef[2]}` : '';
  const inq = st.inq.find((q) => q.orgRef === ref && q.dir === dirId);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkErr, setLinkErr] = useState('');
  // Ссылка для ответа: организация отвечает по ней без регистрации, ответ виден в «Ответах организаций»
  const replyUrl = inq ? `${location.origin}/app#/reply/${inq.token}` : '';
  const ask = mk(grade) + (inq ? `\n\n${replyLine(st.lang, replyUrl)}` : '');
  const addLink = async () => {
    if (!ref || inq) return;
    setLinkBusy(true); setLinkErr('');
    try {
      const r = await api.inquiryCreate({ orgName: o.name.slice(0, 120), orgRef: ref, region, direction: dirId, grade: grade || undefined, lang: st.lang, cohort: st.cohort });
      const q = { code: r.code, token: r.token, org: o.name, orgRef: ref, dir: dirId, at: new Date().toISOString(), contacts: { phones: c.phones, emails: c.emails, website: c.website } };
      patch({ inq: [q, ...getState().inq].slice(0, 30) });
      setCopied(false);
    } catch { setLinkErr(T('ask.link_error')); } finally { setLinkBusy(false); }
  };
  const askRef = useRef<HTMLDivElement>(null);
  // список организаций прокручивается отдельно: открытое сообщение сразу показываем целиком
  useEffect(() => { if (open) askRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [open]);
  const wa = c.phones.map(kzMobile).find(Boolean);
  // Для учителя или родителя: само сообщение плюс контакты организации, чтобы он написал или позвонил сам
  const forAdult = `${o.name}${o.addr ? `, ${o.addr}` : ''}\n${[...c.phones, ...c.emails].join(', ')}\n\n${ask}`;
  const copy = async () => setCopied(await copyText(ask));
  const share = async () => {
    if ((await shareText(forAdult)) === 'unsupported') window.open(`https://wa.me/?text=${encodeURIComponent(forAdult)}`, '_blank', 'noopener');
  };
  const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
  return (
    <li class={on ? 'on' : ''}>
      <b>{o.name}</b> <span class="muted small">· {distanceKm(from, o).toFixed(1).replace('.', ',')} км{o.kind ? ` · ${o.kind}` : ''}</span>
      {o.addr && <div class="small">{o.addr}</div>}
      {o.operator && o.operator !== o.name && <div class="small muted">{T('ex.operator')}: {o.operator}</div>}
      <div class="contacts">
        {c.phones.map((p) => <a key={p} class="ct" href={tel(p)}>📞 {p}</a>)}
        {c.emails.map((m) => <a key={m} class="ct" href={`mailto:${m}`}>✉ {m}</a>)}
        {c.website && <a class="ct" href={c.website} target="_blank" rel="noopener noreferrer">🌐 {T('ex.site')}</a>}
        {c.socials.map((x) => <a key={x.url} class="ct" href={x.url} target="_blank" rel="noopener noreferrer">{x.kind}</a>)}
      </div>
      {hasContacts(o) ? <div class="small muted">{T('ex.contact_src', { src: o.sources.map((x) => (x === 'osm' ? 'OpenStreetMap' : 'Wikidata')).join(', ') })}</div>
        : <div class="small muted">{T('ex.no_contacts')}</div>}
      <div class="small row wrap">
        <a href={`https://2gis.kz/search/${encodeURIComponent(`${o.name} ${place}`)}`} target="_blank" rel="noopener noreferrer">{T('ex.in_2gis')} ↗</a>
        <a href={o.osmUrl} target="_blank" rel="noopener noreferrer">OpenStreetMap ↗</a>
      </div>
      {o.hours && <div class="small muted">{T('ex.hours')}: {o.hours}</div>}
      <button type="button" class="btn btn-ghost btn-block-sm ask-btn" aria-expanded={open} onClick={() => setOpen(!open)}>✉ {T('ask.open')}</button>
      {open && (
        <div class="ask" ref={askRef}>
          <p class="small">{T('ask.hint')}</p>
          <label class="small">{T('ask.grade')}{' '}
            <select value={String(grade)} onChange={(e) => { setGrade(Number((e.target as HTMLSelectElement).value)); setCopied(false); }}>
              <option value="0">{T('ask.grade_none')}</option>
              {[7, 8, 9, 10, 11].map((g) => <option key={g} value={String(g)}>{T('intake.grade_n', { n: g })}</option>)}
            </select>
          </label>
          {ref && !inq && (
            <p><button type="button" class="btn btn-primary btn-block-sm" disabled={linkBusy} onClick={addLink}>{linkBusy ? T('common.loading') : T('ask.add_link')}</button>
              <br /><span class="muted small">{T('ask.add_link_note')}</span></p>
          )}
          {inq && <Banner kind="ok">{T('ask.link_added')} <a href="#/inbox">{T('nav.inbox')}</a></Banner>}
          {linkErr && <Banner kind="warn">{linkErr}</Banner>}
          <textarea readOnly rows={inq ? 13 : 10} aria-label={T('ask.text')} value={ask} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
          <div class="row wrap">
            <button type="button" class="btn btn-ghost" onClick={copy}>{copied ? T('ask.copied') : T('ask.copy')}</button>
            <button type="button" class="btn btn-ghost" onClick={share}>{T('ask.share_adult')}</button>
            {wa && <a class="btn btn-ghost" href={`https://wa.me/${wa}?text=${encodeURIComponent(ask)}`} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>}
            {c.emails[0] && <a class="btn btn-ghost" href={`mailto:${c.emails[0]}?subject=${encodeURIComponent(T('ask.subject'))}&body=${encodeURIComponent(ask)}`}>{T('ask.email')}</a>}
          </div>
          <p class="muted small">{T('ask.safety')}</p>
        </div>
      )}
    </li>
  );
}
