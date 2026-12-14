import { useState } from 'preact/hooks';
import { INTERESTS, type Goal, type Grade, type Interest, type When } from '../../shared/types';
import { ensureSession } from '../api';
import { getState, patch, useStore } from '../store';
import { SKILLS } from '../../shared/skills';
import { Banner, useT } from './components';

const GRADES: Grade[] = [7, 8, 9, 10, 11];
const GOALS: Goal[] = ['know', 'try', 'talk'];
const WHENS: When[] = ['weekday', 'weekend', 'any'];

export function Intake({ defaultGrade = 11 }: { defaultGrade?: Grade }) {
  const T = useT();
  const s = useStore();
  const p = s.profile;
  const [grade, setGrade] = useState<Grade>(p?.grade ?? defaultGrade);
  const [interests, setInterests] = useState<Interest[]>(p?.interests ?? []);
  const [goal, setGoal] = useState<Goal>(p?.goal ?? 'know');
  const [when, setWhen] = useState<When>(p?.when ?? 'any');
  const [skills, setSkills] = useState<string[]>(s.skillsSel);
  const [err, setErr] = useState('');

  const toggle = (i: Interest) =>
    setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : cur.length >= 3 ? cur : [...cur, i]));

  const submit = (e: Event) => {
    e.preventDefault();
    if (!interests.length) { setErr(T('intake.need_interest')); return; }
    // новая анкета = новая сессия (старая остаётся на сервере только как счётчик, без связи с человеком)
    patch({ profile: { grade, interests, goal, when, lang: getState().lang }, skillsSel: skills, sessionId: undefined });
    void ensureSession().catch(() => { /* создадим позже, при записи */ });
    location.hash = '#/list';
  };

  return (
    <form onSubmit={submit}>
      <h1>{T('intake.title')}</h1>

      <fieldset>
        <legend>{T('intake.grade')}</legend>
        <div class="row wrap">
          {GRADES.map((g) => (
            <label class={`pick ${grade === g ? 'on' : ''}`} key={g}>
              <input type="radio" name="grade" checked={grade === g} onChange={() => setGrade(g)} /> {T('intake.grade_n', { n: g })}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{T('intake.interests')}</legend>
        <div class="row wrap">
          {INTERESTS.map((i) => (
            <button type="button" key={i} class={`pick ${interests.includes(i) ? 'on' : ''}`} aria-pressed={interests.includes(i)} onClick={() => toggle(i)}>
              {interests.includes(i) ? '✓ ' : ''}{T(`interest.${i}`)}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{T('intake.goal')}</legend>
        <div class="stack">
          {GOALS.map((g) => (
            <label class={`pick ${goal === g ? 'on' : ''}`} key={g}>
              <input type="radio" name="goal" checked={goal === g} onChange={() => setGoal(g)} /> {T(`goal.${g}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{T('intake.when')}</legend>
        <div class="row wrap">
          {WHENS.map((w) => (
            <label class={`pick ${when === w ? 'on' : ''}`} key={w}>
              <input type="radio" name="when" checked={when === w} onChange={() => setWhen(w)} /> {T(`when.${w}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <details class="optional">
        <summary>{T('intake.skills_opt')}</summary>
        <p class="muted small">{T('intake.skills_note')}</p>
        <div class="row wrap">
          {SKILLS.map((k) => (
            <label class={`pick ${skills.includes(k.id) ? 'on' : ''}`} key={k.id}>
              <input type="checkbox" checked={skills.includes(k.id)} onChange={() => setSkills(skills.includes(k.id) ? skills.filter((x) => x !== k.id) : [...skills, k.id])} /> {k.name[s.lang]}
            </label>
          ))}
        </div>
        <p class="muted small"><a href="#/profile">{T('intake.profile_link')}</a></p>
      </details>

      {err && <Banner kind="error">{err}</Banner>}
      <button class="btn btn-primary" type="submit">{T('intake.submit')}</button>
    </form>
  );
}
