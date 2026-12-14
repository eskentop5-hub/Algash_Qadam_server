import { lazy, Suspense } from 'preact/compat';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, flushOutbox, loadCatalog, type ServerState } from '../api';
import { patch, useStore } from '../store';
import type { Lang } from '../../shared/types';
import { Banner, useT, type Ctx } from './components';
import { Welcome } from './Welcome';
import { Intake } from './Intake';
import { List } from './List';
import { Detail } from './Detail';
import { CompareScreen, RouteScreen } from './Route';
import { Status } from './Status';
import { My } from './My';
import { Inbox } from './Inbox';
import { Reply } from './Reply';
import { Profile } from './Profile';
import { How } from './How';
import { Stats } from './Stats';
import { Place } from './flow/Place';
import { Achievements } from './flow/Achievements';
import { Analysis } from './flow/Analysis';
import { Explore } from './flow/Explore';
import { Home } from './flow/Home';

// Экран организатора грузится отдельным файлом: школьнику он не нужен.
const Organizer = lazy(() => import('./Organizer'));

function useHashRoute(): string[] {
  const parse = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [r, setR] = useState(parse());
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function App() {
  const T = useT();
  const s = useStore();
  const route = useHashRoute();
  const [catalog, setCatalog] = useState<Ctx['catalog']>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(true);
  const [srv, setSrv] = useState<ServerState | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [flushed, setFlushed] = useState<string[]>([]);

  const reload = useCallback(() => {
    setLoading(true);
    void loadCatalog().then((r) => { setCatalog(r?.catalog ?? null); setFromCache(r?.fromCache ?? false); setLoading(false); });
    void api.state().then(setSrv).catch(() => setSrv(null));
  }, []);

  useEffect(() => {
    reload();
    const up = () => { setOnline(true); void flushOutbox().then((c) => c.length && setFlushed(c)); reload(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    void flushOutbox().then((c) => c.length && setFlushed(c));
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [reload]);

  useEffect(() => { document.documentElement.lang = s.lang; document.documentElement.classList.toggle('lite', s.lite); }, [s.lang, s.lite]);

  const ctx: Ctx = { catalog, fromCache, srv, loading, reload };
  const [a, b] = route;
  const isOrg = a === 'org' || a === 'reply';

  let page;
  if (!a) page = s.place ? <Home /> : <Place />;
  else if (a === 'place') page = <Place />;
  else if (a === 'achievements') page = <Achievements />;
  else if (a === 'analysis') page = <Analysis />;
  else if (a === 'explore' && b) page = <Explore ctx={ctx} id={b} />;
  else if (a === 'start') page = <Welcome ctx={ctx} />;
  else if (a === 'intake') page = <Intake defaultGrade={catalog?.place.defaultGrade} />;
  else if (a === 'list') page = <List ctx={ctx} />;
  else if (a === 'route') page = <RouteScreen ctx={ctx} />;
  else if (a === 'compare') page = <CompareScreen ctx={ctx} />;
  else if (a === 'opp' && b) page = <Detail ctx={ctx} id={b} />;
  else if (a === 's' && b) page = <Status ctx={ctx} code={b.toUpperCase()} />;
  else if (a === 'my') page = <My />;
  else if (a === 'inbox') page = <Inbox />;
  else if (a === 'reply' && b) page = <Reply token={b} />;
  else if (a === 'profile') page = <Profile ctx={ctx} />;
  else if (a === 'how') page = <How />;
  else if (a === 'stats') page = <Stats ctx={ctx} />;
  else if (a === 'org' && b) page = <Suspense fallback={<p>{T('common.loading')}</p>}><Organizer token={b} /></Suspense>;
  else page = s.place ? <Home /> : <Place />;

  const setLang = (l: Lang) => patch({ lang: l });
  return (
    <>
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>{T('common.skip')}</a>
      <header class="top">
        <a class="brand" href="#/">{T('app.name')}</a>
        <div class="seg small" role="group" aria-label={T('common.lang')}>
          {(['kk', 'ru'] as Lang[]).map((l) => (
            <button key={l} class={s.lang === l ? 'on' : ''} aria-pressed={s.lang === l} lang={l} onClick={() => setLang(l)}>{l === 'kk' ? 'Қаз' : 'Рус'}</button>
          ))}
        </div>
      </header>
      {catalog?.demo && <Banner kind="warn">{T('demo.banner')}</Banner>}
      {!online && <Banner kind="warn">{T('common.offline')}</Banner>}
      {flushed.length > 0 && <Banner kind="ok">{T('welcome.sent_from_queue', { code: flushed[0] })} <a href={`#/s/${flushed[0]}`}>→</a></Banner>}
      <main id="main" tabIndex={-1}>{page}</main>
      {!isOrg && (
        <footer>
          <p>{T('foot.note')}</p>
          {catalog && catalog.place.confirmed === false && !s.place && <p class="muted small">{T('foot.place_unconfirmed', { place: catalog.place.name[s.lang] })}</p>}
          <p class="row wrap">
            <a href="#/inbox">{T('nav.inbox')}{s.inq.length ? ` (${s.inq.length})` : ''}</a>
            <a href="#/profile">{T('nav.profile')}</a>
            <a href="#/my">{T('nav.my')}</a>
            <a href="#/how">{T('nav.how')}</a>
            <a href="#/stats">{T('nav.stats')}</a>
            <label class="inline-check"><input type="checkbox" checked={s.lite} onChange={(e) => patch({ lite: (e.target as HTMLInputElement).checked })} /> {T('common.lite')}</label>
          </p>
        </footer>
      )}
    </>
  );
}

