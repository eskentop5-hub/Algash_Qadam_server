import type { Catalog, Profile, PublicRequest } from '../shared/types';
import type { AnalyzeInput, AnalyzeResult } from '../shared/analyze';
import { getState, patch } from './store';

export class ApiError extends Error {
  constructor(public code: string, public status: number, public body: Record<string, unknown> = {}) { super(code); }
  get isNetwork() { return this.status === 0; }
}

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, { ...init, signal: ctl.signal, headers: { 'content-type': 'application/json', ...(init.headers || {}) } });
  } catch {
    throw new ApiError('network', 0);
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? 'error', res.status, body as Record<string, unknown>);
  return body as T;
}
const post = <T>(p: string, body?: unknown, headers?: Record<string, string>) =>
  call<T>(p, { method: 'POST', body: body ? JSON.stringify(body) : undefined, headers });

export interface InquiryReply { kind: 'yes' | 'call' | 'no' | 'later'; date: string | null; time: string | null; text: string | null; at: string }
export interface InquiryView { code?: string; org_name: string; org_ref: string; direction: string; grade: number | null; lang: string; created_at: string; reply: InquiryReply | null }
export interface ServerState { connected_orgs: string[]; outdated: string[] }
export interface OrgReq extends PublicRequest { grade: number; interests: string[] }
export interface OrgView {
  org: string;
  opportunities: { id: string; title: { ru: string; kk: string }; slots: { id: string; start: string; end: string; capacity: number; where: string }[]; on_request: boolean; outdated: boolean }[];
  requests: OrgReq[];
}

export const api = {
  state: () => call<ServerState>('/api/state'),
  createSession: (p: Profile, cohort: string) => post<{ sessionId: string }>('/api/session', { ...p, cohort }),
  apply: (sessionId: string, opportunityId: string, slotId: string | null) =>
    post<{ code: string }>('/api/request', { sessionId, opportunityId, slotId }),
  status: (code: string) => call<PublicRequest>(`/api/request/${encodeURIComponent(code)}`),
  accept: (code: string) => post<PublicRequest>(`/api/request/${code}/accept`),
  withdraw: (code: string) => post<PublicRequest>(`/api/request/${code}/withdraw`),
  gap: (interest: string, stage: string, scope: string) => post<{ ok: true }>('/api/gap', { interest, stage, scope }),
  report: (opportunity_id: string, reason: string) =>
    post<{ ok: true; queued: boolean; status: string; verified_at: string }>('/api/report', { opportunity_id, reason }),
  analyze: (input: AnalyzeInput, lang: string) => call<AnalyzeResult>('/api/analyze', { method: 'POST', body: JSON.stringify({ input, lang }) }, 25000),
  inquiryCreate: (b: { orgName: string; orgRef: string; region: string; direction: string; grade?: number; lang: string; cohort?: string }) =>
    post<{ code: string; token: string }>('/api/inquiries', b),
  inquiry: (code: string) => call<InquiryView>(`/api/inquiries/${encodeURIComponent(code)}`),
  inquiryDelete: (code: string) => call<{ deleted: number }>(`/api/inquiries/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  replyView: (token: string) => call<InquiryView>(`/api/reply/${encodeURIComponent(token)}`),
  replySend: (token: string, b: { kind: string; date?: string; time?: string; text?: string }) => post<InquiryView>(`/api/reply/${encodeURIComponent(token)}`, b),
  deleteSession: (id: string) => call<{ deleted: number }>(`/api/session/${id}`, { method: 'DELETE' }),
  orgList: (token: string) => call<OrgView>('/api/org/requests', { headers: { 'x-org-token': token } }),
  orgStatus: (token: string, code: string, body: { status: string; message?: string; proposedSlotId?: string }) =>
    post<PublicRequest>(`/api/org/requests/${code}/status`, body, { 'x-org-token': token }),
  orgOutdated: (token: string, id: string, outdated: boolean) =>
    post<{ outdated: boolean }>(`/api/org/opportunities/${id}/outdated`, { outdated }, { 'x-org-token': token }),
};

// Сессия создаётся при первой возможности. Если сети нет, создадим позже.
export async function ensureSession(): Promise<string> {
  const s = getState();
  if (s.sessionId) return s.sessionId;
  if (!s.profile) throw new ApiError('no_profile', 0);
  const r = await api.createSession(s.profile, s.cohort);
  patch({ sessionId: r.sessionId });
  return r.sessionId;
}

// Отправляем заявки из очереди, когда появилась сеть.
let flushing = false;
export async function flushOutbox(): Promise<string[]> {
  if (flushing) return [];
  flushing = true;
  const sent: string[] = [];
  try {
    for (const item of [...getState().outbox]) {
      try {
        const sid = await ensureSession();
        const { code } = await api.apply(sid, item.opportunityId, item.slotId);
        patch({ codes: [code, ...getState().codes], outbox: getState().outbox.filter((o) => o.id !== item.id) });
        sent.push(code);
      } catch (e) {
        if (e instanceof ApiError && !e.isNetwork) {
          // сервер ответил отказом (закрыто, дубль): очередь не держим
          patch({ outbox: getState().outbox.filter((o) => o.id !== item.id) });
        } else break; // сети нет, попробуем позже
      }
    }
  } finally { flushing = false; }
  return sent;
}

// ---------- каталог ----------
export interface CatalogResult { catalog: Catalog; fromCache: boolean }
const CACHE_KEY = 'fs:catalog';

export async function loadCatalog(): Promise<CatalogResult | null> {
  const lite = getState().lite;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), lite ? 6000 : 4000);
    const res = await fetch('/catalog.json', { cache: lite ? 'default' : 'no-cache', signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('bad');
    const text = await res.text();
    const catalog = JSON.parse(text) as Catalog;
    try { localStorage.setItem(CACHE_KEY, text); } catch { /* места нет, не страшно */ }
    return { catalog, fromCache: false };
  } catch {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) return { catalog: JSON.parse(raw) as Catalog, fromCache: true };
    } catch { /* */ }
    return null;
  }
}
