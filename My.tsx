import { useState } from 'preact/hooks';
import { api } from '../api';
import { getState, resetAll, useStore } from '../store';
import { Banner, useT } from './components';

export function My() {
  const T = useT();
  const s = useStore();
  const [done, setDone] = useState(false);
  const p = s.profile;

  const wipe = async () => {
    if (!confirm(T('my.delete_confirm'))) return;
    const id = getState().sessionId;
    if (id) await api.deleteSession(id).catch(() => null); // если сети нет, на сервере останется только обезличенный счётчик
    await Promise.all(getState().inq.map((q) => api.inquiryDelete(q.code).catch(() => null)));
    resetAll();
    setDone(true);
  };

  return (
    <section>
      <h1>{T('my.title')}</h1>
      {done && <Banner kind="ok">{T('my.deleted')}</Banner>}
      <p class="muted">{T('my.not_collected')}</p>
      <h2>{T('my.used')}</h2>
      {p ? (
        <dl>
          <dt>{T('my.grade')}</dt><dd>{T('intake.grade_n', { n: p.grade })}</dd>
          <dt>{T('my.interests')}</dt><dd>{p.interests.map((i) => T(`interest.${i}`)).join(', ')}</dd>
          <dt>{T('my.goal')}</dt><dd>{T(`goal.${p.goal}`)}</dd>
          <dt>{T('my.when')}</dt><dd>{T(`when.${p.when}`)}</dd>
        </dl>
      ) : <p>{T('my.none')}</p>}
      <p><a class="btn btn-ghost" href="#/profile">{T('nav.profile')}</a></p>
      <h2>{T('my.codes')}</h2>
      {s.codes.length ? <ul class="plain">{s.codes.map((c) => <li key={c}><a href={`#/s/${c}`}>{c}</a></li>)}</ul> : <p>{T('my.none')}</p>}
      <button class="btn btn-danger" onClick={wipe}>{T('my.delete')}</button>
    </section>
  );
}
