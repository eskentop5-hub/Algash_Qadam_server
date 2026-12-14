import { useStore } from '../../store';
import { useT } from '../components';

// Шаги: 1 место → 2 достижения → 3 анализ → 4 карта и сравнение. Пройденные шаги можно открыть снова.
export function Steps({ at }: { at: 1 | 2 | 3 | 4 }) {
  const T = useT();
  const s = useStore();
  const done = [!!s.place, !!s.analysis, !!s.analysis, !!s.direction];
  const href = ['#/place', '#/achievements', '#/analysis', s.direction ? `#/explore/${s.direction}` : '#/analysis'];
  return (
    <ol class="steps" aria-label={T('steps.label')}>
      {[1, 2, 3, 4].map((n) => (
        <li key={n} class={n === at ? 'on' : done[n - 1] ? 'done' : ''} aria-current={n === at ? 'step' : undefined}>
          {n < at || done[n - 1] ? <a href={href[n - 1]}><span class="steps-n">{n}</span> {T(`steps.${n}`)}</a>
            : <span><span class="steps-n">{n}</span> {T(`steps.${n}`)}</span>}
        </li>
      ))}
    </ol>
  );
}
