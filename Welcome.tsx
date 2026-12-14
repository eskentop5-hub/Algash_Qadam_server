import { useState } from 'preact/hooks';
import { useStore } from '../store';
import { Banner, useT, type Ctx } from './components';

export function Welcome({ ctx }: { ctx: Ctx }) {
  const T = useT();
  const s = useStore();
  const [code, setCode] = useState('');
  const place = ctx.catalog?.place.name[s.lang] ?? '';
  return (
    <section>
      <h1>{place ? T('welcome.title', { place }) : T('app.tagline')}</h1>
      <p class="lead">{T('welcome.lead')}</p>
      {s.outbox.length > 0 && <Banner kind="warn">{T('welcome.pending', { n: s.outbox.length })}</Banner>}
      <p><a class="btn btn-primary" href="#/intake">{T('welcome.start')}</a></p>
      {s.profile && <p><a class="btn btn-ghost" href="#/list">{T('welcome.continue')}</a></p>}
      <p class="muted">{T('welcome.noreg')}</p>
      <form class="inline" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) location.hash = `#/s/${c}`; }}>
        <label for="code">{T('welcome.have_code')}</label>
        <div class="row">
          <input id="code" value={code} maxLength={14} autoCapitalize="characters" autoComplete="off" placeholder={T('welcome.code_ph')}
            onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
          <button class="btn" type="submit">{T('welcome.check')}</button>
        </div>
      </form>
      {s.codes.length > 0 && (
        <ul class="plain">{s.codes.map((c) => <li key={c}><a href={`#/s/${c}`}>{c}</a></li>)}</ul>
      )}
    </section>
  );
}
