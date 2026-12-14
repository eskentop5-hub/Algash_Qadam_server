// Шаг 3. Анализ и выбор направления. Не чат: один анализ по введённым данным, результат можно пересчитать.
import { useEffect, useState } from 'preact/hooks';
import { analyzeRules, cleanInput, type AnalyzeResult } from '../../../shared/analyze';
import { DIRECTIONS, directionById } from '../../../shared/directions';
import { api } from '../../api';
import { getState, patch, useStore } from '../../store';
import { Banner, useT } from '../components';
import { Steps } from './Steps';

type Tr = ReturnType<typeof useT>;
export function reasonLine(r: { key: string; params?: Record<string, string | number> }, T: Tr): string {
  const p = { ...r.params };
  if (typeof p.s === 'string') p.s = T(`subj.${p.s}`);
  if (typeof p.level === 'string') p.level = T(`level.${p.level}`);
  if (typeof p.kind === 'string') p.kind = T(`okind.${p.kind}`);
  if (typeof p.i === 'string') p.i = T(`interest.${p.i}`);
  if (typeof p.n === 'number') p.n = String(p.n).replace('.', ',');
  return T(r.key, p);
}

export function Analysis() {
  const T = useT();
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);

  const run = async () => {
    const st = getState();
    if (!st.place) return;
    const input = cleanInput({ ...st.exams, region: st.place.region });
    if (!input) return;
    setBusy(true); setOffline(false);
    let res: AnalyzeResult;
    try { res = await api.analyze(input, st.lang); } catch { res = analyzeRules(input); setOffline(true); }
    patch({ analysis: { ...res, at: new Date().toISOString() } });
    setBusy(false);
  };
  useEffect(() => { if (s.place && !s.analysis) void run(); }, []);

  if (!s.place) return <Banner>{T('flow.need_place')} <a href="#/place">→</a></Banner>;
  const a = s.analysis;

  return (
    <section>
      <Steps at={3} />
      <h1>{T('an.title')}</h1>
      {busy && <p aria-busy="true">{T('an.running')}</p>}
      {a && !busy && (
        <>
          <p class={`engine ${a.engine}`}>{a.engine === 'ai' ? T('an.engine_ai', { model: a.model ?? 'Claude' }) : T('an.engine_rules')}</p>
          {offline && <Banner kind="warn">{T('an.offline')}</Banner>}
          {a.summary && a.summary.length > 0 && <p class="muted">{a.summary.map((x) => reasonLine(x, T)).join(' · ')}</p>}

          {a.directions.length === 0 ? (
            <>
              <Banner>{T('an.n.empty')} <a href="#/achievements">{T('an.add_data')}</a></Banner>
              {/* Польза и без данных: можно сразу открыть любое направление, увидеть организации рядом и зарплаты области */}
              <h2>{T('an.all_dirs')}</h2>
              <p class="muted small">{T('an.all_dirs_note')}</p>
              <ul class="dir-links">
                {DIRECTIONS.map((d) => <li key={d.id}><a class="btn btn-ghost btn-block-sm" href={`#/explore/${d.id}`}>{d.name[s.lang]}</a></li>)}
              </ul>
            </>
          ) : (
            <div class="dirs">
              {a.directions.map((d) => {
                const dir = directionById(d.id)!;
                return (
                  <article class={`card dir fit-${d.fit}`} key={d.id}>
                    <p class="fit">{T(`an.fit.${d.fit}`)}</p>
                    <h2>{dir.name[s.lang]}</h2>
                    {d.ai_explanation && <p class="ai-explanation"><b>{T('an.ai_explanation')}:</b> {d.ai_explanation}</p>}
                    <ul class="reasons">
                      {d.reasons.map((r) => <li key={r.key + JSON.stringify(r.params)}>{reasonLine(r, T)}</li>)}
                    </ul>
                    <a class="btn btn-primary btn-block-sm" href={`#/explore/${d.id}`} onClick={() => patch({ direction: d.id })}>{T('an.choose')}</a>
                  </article>
                );
              })}
            </div>
          )}
          <ul class="plain small muted">{a.notes.map((n) => <li key={n.key}>{reasonLine(n, T)}</li>)}</ul>
          <p class="row wrap">
            <a class="btn btn-ghost" href="#/achievements">{T('an.edit')}</a>
            <button class="btn btn-ghost" onClick={() => void run()}>{T('an.rerun')}</button>
          </p>
        </>
      )}
    </section>
  );
}
