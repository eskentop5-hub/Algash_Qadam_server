// Шаг 2. Достижения: ЕНТ, IELTS, SAT, олимпиады, другие дипломы. Всё необязательно.
// Файлы (фото диплома, сертификат) остаются только на этом телефоне: в анализ уходят только цифры и виды достижений.
import { useState } from 'preact/hooks';
import { OLYMPIAD_LEVELS, OTHER_KINDS, SUBJECTS, type OlympiadLevel, type OtherKind, type Subject } from '../../../shared/directions';
import { INTERESTS, type Interest } from '../../../shared/types';
import { delFile, putFile } from '../../localFiles';
import { getState, patch, placeName, useStore } from '../../store';
import { Banner, useT } from '../components';
import { Steps } from './Steps';

const MAX_FILE = 5 * 1024 * 1024;

export function Achievements() {
  const T = useT();
  const s = useStore();
  const ex = s.exams;
  const [fileErr, setFileErr] = useState('');
  const [examsOpen, setExamsOpen] = useState(false);
  const set = (p: Partial<typeof ex>) => patch({ exams: { ...getState().exams, ...p }, analysis: undefined });
  const numOrUndef = (v: string, lo: number, hi: number) => { const n = Number(v.replace(',', '.')); return v.trim() === '' || !Number.isFinite(n) ? undefined : Math.min(hi, Math.max(lo, n)); };

  if (!s.place) return <Banner>{T('flow.need_place')} <a href="#/place">→</a></Banner>;
  const subj = ex.ent?.subjects ?? [];

  const addFile = async (f: File | undefined, forWhat: string) => {
    setFileErr('');
    if (!f) return;
    if (f.size > MAX_FILE) { setFileErr(T('ach2.file_big')); return; }
    if (!/^(image\/|application\/pdf)/.test(f.type)) { setFileErr(T('ach2.file_type')); return; }
    const id = `${Date.now()}`;
    try {
      await putFile(id, f);
      patch({ files: [...getState().files, { id, name: f.name.slice(0, 80), size: f.size, type: f.type, for: forWhat }] });
    } catch { setFileErr(T('ach2.file_fail')); }
  };

  return (
    <section>
      <Steps at={2} />
      <h1>{T('ach2.title')}</h1>
      <p class="lead">{T('ach2.lead', { place: placeName(s.place, s.lang) })}</p>

      <fieldset>
        <legend>{T('intake.grade')}</legend>
        <div class="row wrap">
          {([7, 8, 9, 10, 11] as const).map((g) => (
            <button key={g} type="button" class={`pick ${ex.grade === g ? 'on' : ''}`} aria-pressed={ex.grade === g} onClick={() => set({ grade: g })}>{T('intake.grade_n', { n: g })}</button>
          ))}
        </div>
      </fieldset>

      {/* 7–9 класс: ЕНТ, IELTS и SAT обычно ещё не сдают, поэтому блок свёрнут, чтобы не пугать младших */}
      {(ex.grade ?? 11) < 10 && !examsOpen && ex.ent?.score == null && ex.ielts == null && ex.sat == null ? (
        <p><button type="button" class="btn btn-ghost btn-block-sm" onClick={() => setExamsOpen(true)}>{T('ach2.exams_open')}</button><br /><span class="muted small">{T('ach2.exams_junior')}</span></p>
      ) : <>
      <fieldset class="exam">
        <legend>{T('ach2.ent')}</legend>
        <label>{T('ach2.ent_score')}
          <input type="number" inputMode="numeric" min={0} max={140} value={ex.ent?.score ?? ''} placeholder="0–140"
            onInput={(e) => set({ ent: { subjects: subj, score: numOrUndef((e.target as HTMLInputElement).value, 0, 140) } })} />
        </label>
        <div class="two-col">
          {[0, 1].map((i) => (
            <label key={i}>{T('ach2.ent_subject', { n: i + 1 })}
              <select value={subj[i] ?? ''} onChange={(e) => {
                const v = (e.target as HTMLSelectElement).value as Subject | '';
                const next = [...subj]; if (v) next[i] = v; else next.splice(i, 1);
                set({ ent: { score: ex.ent?.score, subjects: [...new Set(next.filter(Boolean))].slice(0, 2) } });
              }}>
                <option value="">—</option>
                {SUBJECTS.map((x) => <option key={x} value={x}>{T(`subj.${x}`)}</option>)}
              </select>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset class="exam">
        <legend>{T('ach2.lang_tests')}</legend>
        <div class="two-col">
          <label>IELTS <input type="number" inputMode="decimal" min={0} max={9} step={0.5} value={ex.ielts ?? ''} placeholder="0–9"
            onInput={(e) => set({ ielts: numOrUndef((e.target as HTMLInputElement).value, 0, 9) })} /></label>
          <label>SAT <input type="number" inputMode="numeric" min={400} max={1600} step={10} value={ex.sat ?? ''} placeholder="400–1600"
            onInput={(e) => set({ sat: numOrUndef((e.target as HTMLInputElement).value, 400, 1600) })} /></label>
        </div>
      </fieldset>
      </>}

      <fieldset class="exam">
        <legend>{T('ach2.olymp')}</legend>
        {ex.olympiads.map((o, i) => (
          <div class="olymp" key={i}>
            <select aria-label={T('ach2.subject')} value={o.subject} onChange={(e) => { const a = [...ex.olympiads]; a[i] = { ...o, subject: (e.target as HTMLSelectElement).value as Subject }; set({ olympiads: a }); }}>
              {SUBJECTS.map((x) => <option key={x} value={x}>{T(`subj.${x}`)}</option>)}
            </select>
            <select aria-label={T('ach2.level')} value={o.level} onChange={(e) => { const a = [...ex.olympiads]; a[i] = { ...o, level: (e.target as HTMLSelectElement).value as OlympiadLevel }; set({ olympiads: a }); }}>
              {OLYMPIAD_LEVELS.map((x) => <option key={x} value={x}>{T(`level.${x}`)}</option>)}
            </select>
            <select aria-label={T('ach2.place')} value={o.place ?? ''} onChange={(e) => { const v = Number((e.target as HTMLSelectElement).value); const a = [...ex.olympiads]; a[i] = { ...o, place: v === 1 || v === 2 || v === 3 ? v : undefined }; set({ olympiads: a }); }}>
              <option value="">{T('ach2.participant')}</option>
              {[1, 2, 3].map((n) => <option key={n} value={n}>{T('ach2.place_n', { n })}</option>)}
            </select>
            <button type="button" class="btn btn-ghost" onClick={() => set({ olympiads: ex.olympiads.filter((_, j) => j !== i) })}>{T('common.delete')}</button>
          </div>
        ))}
        {ex.olympiads.length < 5 && <button type="button" class="btn btn-ghost" onClick={() => set({ olympiads: [...ex.olympiads, { subject: 'math', level: 'school' }] })}>+ {T('ach2.add_olymp')}</button>}
      </fieldset>

      <fieldset class="exam">
        <legend>{T('ach2.other')}</legend>
        {ex.other.map((o, i) => (
          <div class="olymp" key={i}>
            <select aria-label={T('ach2.kind')} value={o.kind} onChange={(e) => { const a = [...ex.other]; a[i] = { ...o, kind: (e.target as HTMLSelectElement).value as OtherKind }; set({ other: a }); }}>
              {OTHER_KINDS.map((x) => <option key={x} value={x}>{T(`okind.${x}`)}</option>)}
            </select>
            <input aria-label={T('ach2.other_title')} value={o.title} maxLength={80} placeholder={T('ach2.other_ph')}
              onInput={(e) => { const a = [...ex.other]; a[i] = { ...o, title: (e.target as HTMLInputElement).value }; set({ other: a }); }} />
            <button type="button" class="btn btn-ghost" onClick={() => set({ other: ex.other.filter((_, j) => j !== i) })}>{T('common.delete')}</button>
          </div>
        ))}
        {ex.other.length < 5 && <button type="button" class="btn btn-ghost" onClick={() => set({ other: [...ex.other, { kind: 'project', title: '' }] })}>+ {T('ach2.add_other')}</button>}
        <p class="muted small">{T('ach2.other_note')}</p>
      </fieldset>

      <fieldset class="exam">
        <legend>{T('ach2.files')}</legend>
        <p class="muted small">{T('ach2.files_note')}</p>
        <label class="btn btn-ghost file-btn">{T('ach2.file_add')}
          <input type="file" accept="image/*,application/pdf" class="sr" onChange={(e) => { const el = e.target as HTMLInputElement; void addFile(el.files?.[0], 'other'); el.value = ''; }} />
        </label>
        {fileErr && <Banner kind="warn">{fileErr}</Banner>}
        {s.files.length > 0 && (
          <ul class="plain">
            {s.files.map((f) => (
              <li key={f.id} class="row wrap">📎 {f.name} <span class="muted small">({Math.round(f.size / 1024)} КБ)</span>
                <button type="button" class="link" onClick={() => { void delFile(f.id); patch({ files: getState().files.filter((x) => x.id !== f.id) }); }}>{T('common.delete')}</button></li>
            ))}
          </ul>
        )}
      </fieldset>

      <fieldset>
        <legend>{T('ach2.interests')}</legend>
        <div class="row wrap">
          {INTERESTS.map((i) => {
            const on = ex.interests.includes(i);
            return <button key={i} type="button" class={`pick ${on ? 'on' : ''}`} aria-pressed={on}
              onClick={() => set({ interests: on ? ex.interests.filter((x) => x !== i) : ex.interests.length < 3 ? [...ex.interests, i as Interest] : ex.interests })}>{T(`interest.${i}`)}</button>;
          })}
        </div>
      </fieldset>

      <p><a class="btn btn-primary btn-block-sm" href="#/analysis">{T('ach2.analyze')}</a></p>
      <p class="muted small">{T('ach2.privacy')}</p>
    </section>
  );
}
