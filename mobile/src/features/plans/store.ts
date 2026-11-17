// The person's reading plans, kept here so the Plan tab and a plan's page show the same thing.
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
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

export async function loadPlans(api: Api) {
  try {
    plans = (await api<{ plans: Plan[] }>('GET', '/api/plans')).plans;
    failed = false;
  } catch {
    failed = true;
  }
  emit();
}
const put = (p: Plan) => {
  plans = plans ? (plans.some((x) => x.id === p.id) ? plans.map((x) => (x.id === p.id ? p : x)) : [p, ...plans]) : [p];
  emit();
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
  } catch (e) {
    if (old) put(old);
    oops(e);
    return null;
  }
}
export async function deletePlan(api: Api, id: number) {
  try {
    await api('DELETE', `/api/plans/${id}`);
    plans = (plans || []).filter((x) => x.id !== id);
    emit();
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
