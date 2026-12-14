import { useState } from 'preact/hooks';
import { directionById } from '../../../shared/directions';
import { regionById } from '../../../shared/regions';
import { useStore } from '../../store';
import { useT } from '../components';
import { Steps } from './Steps';

// Возврат в приложение: что уже выбрано и куда продолжить. Плюс проверка статуса заявки по коду.
export function Home() {
  const T = useT();
  const s = useStore();
  const [code, setCode] = useState('');
  const next = !s.analysis ? '#/achievements' : s.direction ? `#/explore/${s.direction}` : '#/analysis';
  return (
    <section>
      <Steps at={1} />
      <h1>{T('home.title')}</h1>
      <ul class="plain">
        <li><b>{T('steps.1')}:</b> {s.place?.name}, {regionById(s.place?.region ?? '')?.name[s.lang]}</li>
        {s.direction && <li><b>{T('home.dir')}:</b> {directionById(s.direction)?.name[s.lang]}</li>}
      </ul>
      <p><a class="btn btn-primary btn-block-sm" href={next}>{T('home.continue')}</a></p>
      <p><a href="#/place">{T('ex.change_place')}</a> · <a href="#/achievements">{T('an.edit')}</a></p>
      <form class="inline" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) location.hash = `#/s/${c}`; }}>
        <label for="code">{T('welcome.have_code')}</label>
        <div class="row">
          <input id="code" value={code} maxLength={14} autoCapitalize="characters" autoComplete="off" placeholder={T('welcome.code_ph')}
            onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
          <button class="btn" type="submit">{T('welcome.check')}</button>
        </div>
      </form>
    </section>
  );
}
