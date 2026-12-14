// Шаг 1. Официальный индекс КАТО хранится локально и может искать без сети.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { REGIONS, regionById } from '../../../shared/regions';
import { katoDistricts, loadKato, locatePlace, norm, searchKato, withLocated, type KatoIndex, type KatoPlace } from '../../geo';
import { getState, patch, placeName, useStore, type Place as P } from '../../store';
import { Banner, useT } from '../components';
import { Steps } from './Steps';

function localityName(x: KatoPlace, lang: 'ru' | 'kk') { return lang === 'kk' ? x.kk : x.ru; }

export function Place() {
  const T = useT();
  const s = useStore();
  const [index, setIndex] = useState<KatoIndex | null>(null);
  const [regionData, setRegionData] = useState<KatoIndex | null>(null);
  const [region, setRegion] = useState(s.place?.region ?? '');
  const [district, setDistrict] = useState(s.place?.districtCode ?? '');
  const [q, setQ] = useState('');
  const [failed, setFailed] = useState(false);
  const [regionFailed, setRegionFailed] = useState(false);
  const [regionLoading, setRegionLoading] = useState(false);
  const [pick, setPick] = useState<P | null>(s.place ?? null);
  const [locating, setLocating] = useState(false);

  useEffect(() => { void loadKato().then(setIndex).catch(() => setFailed(true)); }, []);
  const regionCode = index?.regions.find((r) => r.id === region)?.code;
  useEffect(() => {
    if (!regionCode) { setRegionData(null); setRegionFailed(false); setRegionLoading(false); return; }
    let alive = true;
    setRegionData(null); setRegionFailed(false); setRegionLoading(true);
    void loadKato(regionCode).then((data) => { if (alive) setRegionData(data); }).catch(() => { if (alive) setRegionFailed(true); }).finally(() => { if (alive) setRegionLoading(false); });
    return () => { alive = false; };
  }, [regionCode]);
  const reg = regionById(region);
  const activeIndex = regionData?.regions.find((r) => r.id === region) ? regionData : null;
  const katoRegion = activeIndex?.regions.find((r) => r.id === region);
  const districtOptions = useMemo(() => index && katoRegion ? katoDistricts(index, katoRegion.code).sort((a, b) => a.ru.localeCompare(b.ru, s.lang)) : [], [index, katoRegion?.code, s.lang]);
  const nq = norm(q);
  const local = useMemo(() => {
    if (!activeIndex || !katoRegion) return [];
    return activeIndex.places.filter((x) => {
      if (x.region_code !== katoRegion.code || (district && x.district_code !== district)) return false;
      if (!nq) return true;
      const d = activeIndex.districts.find((v) => v.code === x.district_code);
      return x.code.includes(q.trim()) || norm(x.ru).includes(nq) || norm(x.kk).includes(nq)
        || x.district_code.startsWith(q.trim()) || (!!d && (norm(d.ru).includes(nq) || norm(d.kk).includes(nq)));
    }).sort((a, b) => a.ru.localeCompare(b.ru, s.lang)).slice(0, 24);
  }, [activeIndex, katoRegion?.code, district, nq, q, s.lang]);
  const matchedDistrict = q.trim() ? index?.districts.find((d) => d.region_code === katoRegion?.code && (d.code === q.trim() || norm(d.ru).includes(nq) || norm(d.kk).includes(nq))) : undefined;
  const administrativeMatches = useMemo(() => {
    if (!activeIndex || !katoRegion || q.trim().length < 2) return [];
    return searchKato(activeIndex, q, katoRegion.code, district, 12).filter((x) => !x.selectable);
  }, [activeIndex, katoRegion?.code, district, q]);

  const choose = (x: KatoPlace) => {
    const geo = x.coordinates;
    choosePlace({
      name: x.ru,
      nameByLang: { ru: x.ru, kk: x.kk },
      region: reg?.id ?? '', regionCode: x.region_code, districtCode: x.district_code,
      katoCode: x.code, lat: geo?.[0], lon: geo?.[1], coordinateSource: geo ? `${geo[2]}:${geo[3]}` : undefined,
      source: 'kato',
    });
  };
  const choosePlace = (p: P) => {
    setPick(p);
    if (p.lat != null || !p.katoCode) return;
    // Координат в КАТО нет: ищем точку села в OpenStreetMap. Ждать не обязательно, можно сразу идти дальше.
    const code = p.katoCode;
    setLocating(true);
    void locatePlace(code).then((l) => {
      setLocating(false);
      setPick((cur) => (cur?.katoCode === code ? withLocated(cur, l) : cur));
      const st = getState().place;
      if (st?.katoCode === code && st.lat == null) patch({ place: withLocated(st, l) });
    });
  };
  const confirm = (to = '#/achievements') => {
    if (!pick) return;
    patch({ place: pick, analysis: undefined, direction: undefined });
    location.hash = to;
  };

  return (
    <section>
      <Steps at={1} />
      <h1>{T('place.title')}</h1>
      <p class="lead">{T('place.lead')}</p>

      {failed && <Banner kind="error">{T('place.index_error')}</Banner>}
      {regionFailed && <Banner kind="error">{T('place.region_error')}</Banner>}
      {index && <p class="muted small">{T('place.source_note', { version: index.source.updated, n: index.source.classifier_rows })} · <a href={index.source.url} target="_blank" rel="noopener noreferrer">БНС, КАТО ↗</a></p>}

      <label for="region"><b>{T('place.region')}</b></label>
      <select id="region" value={region} onChange={(e) => { setRegion((e.target as HTMLSelectElement).value); setDistrict(''); setPick(null); }}>
        <option value="">{T('place.region_ph')}</option>
        {REGIONS.map((r) => {
          const code = index?.regions.find((x) => x.id === r.id)?.code;
          return <option key={r.id} value={r.id}>{r.name[s.lang]}{code ? ` · ${code}` : ''}</option>;
        })}
      </select>
      <p class="muted small">{T('place.coverage_note')}</p>

      {reg && index && (
        <>
          <label for="district"><b>{T('place.district')}</b></label>
          <select id="district" value={district} onChange={(e) => { setDistrict((e.target as HTMLSelectElement).value); setPick(null); }}>
            <option value="">{T('place.all_districts')}</option>
            {districtOptions.map((d) => <option key={d.code} value={d.code}>{s.lang === 'kk' ? d.kk : d.ru} · {d.code}</option>)}
          </select>

          <label for="q"><b>{T('place.search')}</b></label>
          <input id="q" value={q} autoComplete="off" inputMode="search" placeholder={T('place.search_ph')} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setPick(null); }} />
          {matchedDistrict && !district && <button type="button" class="link" onClick={() => setDistrict(matchedDistrict.code)}>{T('place.use_district', { name: s.lang === 'kk' ? matchedDistrict.kk : matchedDistrict.ru })}</button>}

          {administrativeMatches.length > 0 && <div class="admin-matches" aria-label={T('place.admin_matches')}>
            <p class="muted small">{T('place.admin_matches')}</p>
            {administrativeMatches.map((x) => {
              const name = s.lang === 'kk' ? x.kk : x.ru;
              const isDistrict = index.districts.some((d) => d.code === x.code);
              return isDistrict
                ? <button key={`${x.kind}:${x.code}`} type="button" class="link" onClick={() => { setDistrict(x.code); setPick(null); }}>{name} · КАТО {x.code}</button>
                : <p key={`${x.kind}:${x.code}`} class="muted small">{name} · КАТО {x.code} · {T('place.admin_unit')}</p>;
            })}
          </div>}

          {regionLoading && <p class="muted" aria-busy="true">{T('common.loading')}</p>}
          {activeIndex && <ul class="picklist" aria-label={T('place.quick')}>
            {local.map((x) => {
              const n = localityName(x, s.lang);
              const path = activeIndex.districts.find((d) => d.code === x.district_code);
              const active = pick?.katoCode === x.code;
              return <li key={x.code}>
                <button type="button" class={`pick ${active ? 'on' : ''}`} aria-pressed={active} onClick={() => choose(x)}>
                  <span><b>{n}</b><br /><span class="muted small">{x.kind === 'city' ? T('place.kind.city') : x.kind === 'town' ? T('place.kind.town') : x.kind === 'village' ? T('place.kind.village') : T('place.kind.other')} · {s.lang === 'kk' ? path?.kk : path?.ru} · КАТО {x.code}</span>
                    {x.coordinates ? <><br /><span class="small">{T('place.coord_source', { source: x.coordinates[2] })}</span></> : <><br /><span class="muted small">{T('place.no_coordinates')}</span></>}</span>
                </button>
              </li>;
            })}
          </ul>}
          {activeIndex && local.length === 0 && q.trim().length > 1 && <Banner>{T('place.no_match')}</Banner>}
          {activeIndex && !q && local.length === 24 && <p class="muted small">{T('place.more_match')}</p>}
        </>
      )}

      {pick && (
        <div class="picked" role="status">
          <p><b>{T('place.chosen')}:</b> {placeName(pick, s.lang)}, {regionById(pick.region)?.name[s.lang]}</p>
          <p class="muted small">{T('place.kato_code', { code: pick.katoCode ?? '' })}{pick.coordinateSource ? ` · ${T('place.coord_source', { source: pick.coordinateSource.split(':')[0] })}` : locating ? '' : ` · ${T('place.no_coordinates')}`}</p>
          {locating && <p class="small" aria-busy="true">{T('place.locating')}</p>}
          {!locating && pick.located === 'none' && <p class="muted small">{T('place.not_located')}</p>}
          <button class="btn btn-primary btn-block-sm" onClick={() => confirm()}>{T('place.next')}</button>
          {/* Польза сразу, без достижений и анкеты: направления → организации рядом с контактами и готовым сообщением */}
          <button class="btn btn-ghost btn-block-sm" onClick={() => confirm('#/analysis')}>{T('place.skip')}</button>
        </div>
      )}
      <p class="muted small">{T('place.privacy')}</p>
    </section>
  );
}
