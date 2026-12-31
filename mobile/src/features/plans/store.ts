// The person's reading plans, kept here so the Plan tab and a plan's page show the same thing.
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
import { getValue, setJson } from '../../lib/storage';
import { toast } from '../chat/store';
import type { Plan, Reading } from './plans';

let plans: Plan[] | null = null;
let failed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => subs.delete(f));
export function usePlans() {
  return useSyncExternalStore(subscribe, () => plans, () => plans);
}
export const plansFailed = () => failed;
const oops = (e: any) => toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');

// The plans are kept on the device (per account), so the Plan tab shows them with no connection; days ticked off
// while offline are kept too and sent when the server can be reached again.
let who = '';
type Kept = { plans: Plan[] | null; ticks: Record<string, string[]> };
let ticks: Record<string, string[]> = {}; // plan id -> its days ticked off, still to be sent
const keep = () => { if (who) setJson(`plans.${who}`, { plans, ticks } satisfies Kept); };
async function startUser(uid: number | string | undefined) {
  const k = String(uid ?? '');
  if (!k || k === who) return;
  who = k;
  const kept = await getValue<Kept>(`plans.${k}`, { plans: null, ticks: {} });
  ticks = kept.ticks || {};
  if (!plans) { plans = kept.plans; emit(); }
}
async function sendTicks(api: Api) {
  for (const [id, done] of Object.entries(ticks)) {
    try {
      const p = (await api<{ plan: Plan }>('PUT', `/api/plans/${id}`, { done })).plan;
      delete ticks[id];
      put(p);
    } catch (e: any) {
      if (e?.status === 0) return;
      delete ticks[id]; // (the plan is gone, or the server said no)
    }
  }
  keep();
}
export async function loadPlans(api: Api, uid?: number | string) {
  await startUser(uid);
  try {
    if (Object.keys(ticks).length) await sendTicks(api);
    plans = (await api<{ plans: Plan[] }>('GET', '/api/plans')).plans.map((p) => (ticks[p.id] ? { ...p, done: ticks[p.id] } : p));
    failed = false;
    keep();
  } catch {
    failed = !plans;
  }
  emit();
}
const put = (p: Plan) => {
  plans = plans ? (plans.some((x) => x.id === p.id) ? plans.map((x) => (x.id === p.id ? p : x)) : [p, ...plans]) : [p];
  emit();
  keep();
  return p;
};
export async function createPlan(api: Api, body: { template?: string; title: string; startDay: string; total?: number; items?: Plan['items'] }) {
  try {
    return put((await api<{ plan: Plan }>('POST', '/api/plans', body)).plan);
  } catch (e) {
    oops(e);
    return null;
  }
}
export async function updatePlan(api: Api, id: number, body: Partial<Pick<Plan, 'title' | 'startDay' | 'items' | 'done'>>) {
  const old = plans?.find((x) => x.id === id);
  if (old && body.done) put({ ...old, done: body.done }); // (shown at once)
  try {
    return put((await api<{ plan: Plan }>('PUT', `/api/plans/${id}`, body)).plan);
  } catch (e: any) {
    // (No connection: a day ticked off stays ticked, and is sent later.)
    if (e?.status === 0 && old && body.done && Object.keys(body).length === 1) {
      ticks[id] = body.done;
      keep();
      return { ...old, done: body.done };
    }
    if (old) put(old);
    oops(e);
    return null;
  }
}
export async function deletePlan(api: Api, id: number) {
  try {
    await api('DELETE', `/api/plans/${id}`);
    plans = (plans || []).filter((x) => x.id !== id);
    delete ticks[id];
    emit();
    keep();
    return true;
  } catch (e) {
    oops(e);
    return false;
  }
}
/** Tick a day off (or untick it). */
export function toggleDay(api: Api, p: Plan, dayId: string) {
  const done = p.done.includes(dayId) ? p.done.filter((x) => x !== dayId) : [...p.done, dayId];
  return updatePlan(api, p.id, { done });
}
/** Open the Bible at a reading's first chapter. */
export function openReading(goTo: (p: { book: string; chapter: number }) => void, r: Reading) {
  goTo({ book: r.book, chapter: r.from });
  if (router.canDismiss()) router.dismissTo('/');
  else router.navigate('/');
}
