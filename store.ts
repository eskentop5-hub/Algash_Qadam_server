import { useEffect, useState } from 'preact/hooks';
import type { Achievement, Lang, Profile } from '../shared/types';
import type { AnalyzeInput, AnalyzeResult } from '../shared/analyze';

export interface OutboxItem { id: string; opportunityId: string; slotId: string | null; at: string }
// Выбранный населённый пункт. Хранится только на телефоне. Серверу для анализа уходит лишь id региона.
export interface Place { name: string; nameByLang?: { ru: string; kk: string }; region: string; regionCode?: string; districtCode?: string; katoCode?: string; lat?: number; lon?: number; coordinateSource?: string; source: 'kato' | 'geonames' | 'osm' | 'capital'; osm?: string; pop?: number; located?: 'osm' | 'none' }
export const placeName = (place: Place, lang: Lang) => place.nameByLang?.[lang] || place.name;
// Файл-подтверждение (диплом, сертификат): только на телефоне, никуда не отправляется.
export interface LocalFile { id: string; name: string; size: number; type: string; for: string }

// Обращение к организации с карты: код для просмотра ответа и ссылка для ответа. Только на этом телефоне.
export interface Inquiry { code: string; token: string; org: string; orgRef: string; dir: string; at: string; contacts: { phones: string[]; emails: string[]; website?: string } }

export interface State {
  lang: Lang;
  profile?: Profile;
  sessionId?: string;
  cohort: string;        // метка группы тестирования из ссылки ?c=...
  codes: string[];       // коды поданных заявок
  gapSent: string[];     // на какие пробелы уже отправлена просьба
  lite: boolean;         // режим экономии трафика
  anyLang: boolean;
  outbox: OutboxItem[];  // заявки, которые ждут интернета
  ach: Achievement[];    // личный след: до 3 достижений, только на этом устройстве
  skillsSel: string[];   // навыки, которые школьник отметил сам (необязательно)
  seeking: string;       // «что я ищу», одна строка, только на устройстве
  reported: string[];    // на какие возможности уже отправлено сообщение об ошибке (чтобы не слать повторно)
  intro: Record<string, string>; // черновики короткого представления по возможностям, только на устройстве
  notes: Record<string, string>; // заметка после пробы: id возможности -> текст, только на устройстве
  place?: Place;
  exams: Omit<AnalyzeInput, 'region'>; // баллы и достижения для анализа, только на устройстве
  files: LocalFile[];                  // список приложенных файлов; сами файлы в IndexedDB этого телефона
  analysis?: AnalyzeResult & { at: string };
  direction?: string;
  inq: Inquiry[];                      // обращения к организациям (код и ссылка для ответа)
}

const KEY = 'fs:v1';
const initial = (): State => ({ lang: 'kk', cohort: 'public', codes: [], gapSent: [], lite: false, anyLang: false, outbox: [], ach: [], notes: {}, skillsSel: [], seeking: '', reported: [], intro: {}, exams: { grade: 11, olympiads: [], other: [], interests: [] }, files: [], inq: [] });

function read(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') return { ...initial(), ...s };
  } catch { /* localStorage может быть недоступен */ }
  return initial();
}

let state: State = read();
const listeners = new Set<() => void>();

export const getState = () => state;
export function patch(p: Partial<State>) {
  state = { ...state, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* не критично */ }
  listeners.forEach((l) => l());
}
export function resetAll() {
  state = initial();
  try { localStorage.removeItem(KEY); localStorage.removeItem('fs:catalog'); localStorage.removeItem('fs:osm'); sessionStorage.clear(); indexedDB.deleteDatabase('fs-files'); } catch { /* */ }
  listeners.forEach((l) => l());
}
export function useStore(): State {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

export const mySkills = (): string[] => [...new Set([...getState().skillsSel, ...getState().ach.filter((a) => a.title.trim()).flatMap((a) => a.skills)])];
