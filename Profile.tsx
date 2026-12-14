// Мини-профиль («портфолио первого шага»): добровольный, редактируемый, хранится только на устройстве.
// Используются только факты, которые ввёл школьник. «Указал ученик» и «есть пример» разделены.
import { SKILLS } from '../../shared/skills';
import type { Achievement } from '../../shared/types';
import { getState, patch, useStore } from '../store';
import { Banner, useT, type Ctx } from './components';

const upd = (id: string, p: Partial<Achievement>) => patch({ ach: getState().ach.map((a) => (a.id === id ? { ...a, ...p } : a)) });

export function wipeProfile() {
  patch({ ach: [], notes: {}, seeking: '', skillsSel: [], intro: {} });
}

export function Profile(_: { ctx: Ctx }) {
  const T = useT();
  const s = useStore();
  const p = s.profile;
  const toggleSel = (id: string) => patch({ skillsSel: s.skillsSel.includes(id) ? s.skillsSel.filter((x) => x !== id) : [...s.skillsSel, id] });
  return (
    <section>
      <h1>{T('prof.title')}</h1>
      <p class="muted">{T('prof.lead')}</p>
      <Banner kind="info">{T('prof.local')}</Banner>

      <h2>{T('prof.direction')}</h2>
      <p>{p ? p.interests.map((i) => T(`interest.${i}`)).join(', ') : T('my.none')} <a href="#/intake">{T('list.change')}</a></p>

      <h2>{T('prof.seeking')}</h2>
      <label for="seek" class="sr">{T('prof.seeking')}</label>
      <input id="seek" type="text" maxLength={140} value={s.seeking} placeholder={T('prof.seeking_ph')} onInput={(e) => patch({ seeking: (e.target as HTMLInputElement).value })} />

      <h2>{T('prof.skills')}</h2>
      <p class="muted small">{T('prof.skills_note')}</p>
      <div class="row wrap">
        {SKILLS.map((k) => (
          <label class={`pick ${s.skillsSel.includes(k.id) ? 'on' : ''}`} key={k.id}>
            <input type="checkbox" checked={s.skillsSel.includes(k.id)} onChange={() => toggleSel(k.id)} /> {k.name[s.lang]}
          </label>
        ))}
      </div>

      <h2>{T('ach.title')}</h2>
      <p class="muted">{T('ach.lead')}</p>
      {s.ach.map((a, n) => (
        <div class="card" key={a.id}>
          <p>
            <span class={`chip ${a.proof?.trim() ? 'ev-confirmed' : 'ev-unverified'}`}>{a.proof?.trim() ? T('prof.has_proof') : T('prof.self_declared')}</span>
          </p>
          <label for={`t${a.id}`}>{T('ach.name')} {n + 1}</label>
          <input id={`t${a.id}`} type="text" maxLength={80} value={a.title} placeholder={T('ach.ph')} onInput={(e) => upd(a.id, { title: (e.target as HTMLInputElement).value })} />
          <label for={`d${a.id}`}>{T('ach.date')}</label>
          <input id={`d${a.id}`} type="date" value={a.date ?? ''} max={new Date().toISOString().slice(0, 10)} onInput={(e) => upd(a.id, { date: (e.target as HTMLInputElement).value || undefined })} />
          <label for={`p${a.id}`}>{T('prof.proof')}</label>
          <input id={`p${a.id}`} type="text" maxLength={140} value={a.proof ?? ''} placeholder={T('prof.proof_ph')} onInput={(e) => upd(a.id, { proof: (e.target as HTMLInputElement).value })} />
          <fieldset>
            <legend>{T('ach.skills')}</legend>
            <div class="row wrap">
              {SKILLS.map((k) => (
                <label key={k.id} class={`pick ${a.skills.includes(k.id) ? 'on' : ''}`}>
                  <input type="checkbox" checked={a.skills.includes(k.id)}
                    onChange={() => upd(a.id, { skills: a.skills.includes(k.id) ? a.skills.filter((x) => x !== k.id) : [...a.skills, k.id].slice(0, 3) })} /> {k.name[s.lang]}
                </label>
              ))}
            </div>
          </fieldset>
          <button class="btn btn-ghost" onClick={() => patch({ ach: getState().ach.filter((x) => x.id !== a.id) })}>{T('ach.remove')}</button>
        </div>
      ))}
      {s.ach.length < 3
        ? <button class="btn btn-primary" onClick={() => patch({ ach: [...s.ach, { id: `${Date.now()}`, title: '', skills: [] }] })}>{T('ach.add')}</button>
        : <p class="muted">{T('ach.max')}</p>}

      <h2>{T('prof.intro_h')}</h2>
      <p class="muted">{T('prof.intro_note')}</p>

      {Object.keys(s.notes).length > 0 && (
        <>
          <h2>{T('note.mine')}</h2>
          <ul class="plain">{Object.entries(s.notes).filter(([, v]) => v).map(([k, v]) => <li key={k}><a href={`#/opp/${k}`}>{k}</a>: {v}</li>)}</ul>
        </>
      )}

      <h2>{T('prof.wipe_h')}</h2>
      <button class="btn btn-danger" onClick={() => { if (confirm(T('prof.wipe_confirm'))) wipeProfile(); }}>{T('prof.wipe')}</button>
    </section>
  );
}
