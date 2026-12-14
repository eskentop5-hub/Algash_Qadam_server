import { WEIGHTS } from '../../shared/matching';
import { useT } from './components';

export function How() {
  const T = useT();
  return (
    <section>
      <h1>{T('how.title')}</h1>
      <p>{T('how.p1')}</p>
      <h2>{T('how.levels')}</h2>
      <ul>
        {(['confirmed', 'public_source', 'unverified'] as const).map((l) => (
          <li key={l}><strong>{T(`evidence.${l}`)}.</strong> {T(`evidence.${l}.help`)}</li>
        ))}
      </ul>
      <h2>{T('how.weights')}</h2>
      <ul>
        {(['interest', 'format', 'time', 'evidence', 'soon'] as const).map((k) => (
          <li key={k}>{T(`how.w.${k}`)}: {Math.round(WEIGHTS[k] * 100)}%</li>
        ))}
      </ul>
      <p><strong>{T('how.heuristic')}</strong></p>
      <p>{T('how.not')}</p>
      <p>{T('how.ai')}</p>
      <p>{T('how.privacy')}</p>
      <p>{T('how.safe')}</p>
    </section>
  );
}
