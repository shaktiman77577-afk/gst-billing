// The account's plan: server calls, the saved copy on the phone, and buying.
//
// - Server: Selection Lab API (/api/gst). It makes the Razorpay order, checks the
//   payment and keeps the plan. The app never decides an amount or an expiry.
// - Login there is this app's own Supabase login: the access token is sent along.
// - The last answer is saved, so the plan and the locks also hold offline.
// - Razorpay's native module is loaded only when buying, so it can never stop
//   the app from opening.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../theme';
import { DEFAULT_CONFIG, Member, PayConfig, Plan } from './plans';
import { supabase } from './supabase';

const API = 'https://api.selectionlab.online/api/gst';
const CONFIG_KEY = 'pay_config_v1';
const MEMBER_KEY = 'pay_member_v1'; // { userId, member }
const PENDING_KEY = 'pay_pending_v1'; // { userId, proof }: paid, but not confirmed by the server yet
const FRESH_MS = 5 * 60_000;

type Proof = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message); // status 0 = no internet
  }
}

async function call<T>(path: string, body?: unknown, login = true): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (login) {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new ApiError(0, 'no session');
    headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20_000);
  try {
    const res = await fetch(API + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: stop.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, String(json?.detail ?? res.status));
    return json as T;
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, String((e as Error)?.message ?? e));
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Shared state: every screen reads the same copy ----------

export type PlanState = { config: PayConfig; member: Member | null; userId: string | null; ready: boolean };

let state: PlanState = { config: DEFAULT_CONFIG, member: null, userId: null, ready: false };
const listeners = new Set<() => void>();

export const getPlanState = () => state;
export function subscribePlan(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
function set(patch: Partial<PlanState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
const save = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);

const goodConfig = (c: PayConfig | null): c is PayConfig =>
  typeof c?.payments_enabled === 'boolean' && typeof c.free_bills_per_month === 'number' && Array.isArray(c.plans) && c.plans.length > 0;

async function setMember(userId: string, member: Member) {
  if (state.userId === userId) set({ member });
  await save(MEMBER_KEY, { userId, member });
}

let running: Promise<void> | null = null;
let runningFor: string | null = null;
let freshAt = 0;

/** Loads the saved copy, then asks the server (at most every 5 minutes unless forced). */
export async function loadPlan(userId: string | null, force = false): Promise<void> {
  if (running && runningFor === userId && !force) return running;
  if (running) await running;
  if (!force && state.userId === userId && Date.now() - freshAt < FRESH_MS) return;
  runningFor = userId;
  running = load(userId).finally(() => {
    running = null;
  });
  return running;
}

async function load(userId: string | null): Promise<void> {
  if (!state.ready || state.userId !== userId) {
    const [config, saved] = await Promise.all([
      readJson<PayConfig>(CONFIG_KEY),
      readJson<{ userId: string; member: Member }>(MEMBER_KEY),
    ]);
    set({
      ...(goodConfig(config) ? { config } : {}),
      userId,
      member: saved && saved.userId === userId ? saved.member : null,
      ready: true,
    });
  }
  let ok = true;
  try {
    const config = await call<PayConfig>('/config', undefined, false);
    if (goodConfig(config)) {
      set({ config });
      await save(CONFIG_KEY, config);
    }
  } catch {
    ok = false; // offline: the saved copy stays
  }
  if (userId) {
    try {
      await sendPending(userId);
      if (state.config.payments_enabled) await setMember(userId, await call<Member>('/membership'));
    } catch {
      ok = false;
    }
  }
  if (ok) freshAt = Date.now();
}

/** A payment the server has not confirmed yet is sent again until it answers. */
async function sendPending(userId: string): Promise<void> {
  const p = await readJson<{ userId: string; proof: Proof }>(PENDING_KEY);
  if (!p || p.userId !== userId) return;
  try {
    await setMember(userId, await call<Member>('/verify', p.proof));
  } catch (e) {
    if ((e as ApiError).status !== 400) throw e; // 400 = the server will never accept it
  }
  await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
}

// ---------- Buying ----------

/**
 * paid      — plan is on.
 * confirming— money was paid but the server could not be reached. Never ask to pay again.
 * cancelled — closed by the user. offline / failed — no money was taken by this attempt.
 */
export type BuyResult = 'paid' | 'confirming' | 'cancelled' | 'offline' | 'failed';

export async function buyPlan(plan: Plan, userId: string, email: string | null): Promise<BuyResult> {
  let proof: Proof;
  try {
    const order = await call<{ order_id: string; amount_paise: number; key_id: string }>('/order', { plan_id: plan.id });
    const Razorpay = (await import('react-native-razorpay')).default;
    const paid = await Razorpay.open({
      key: order.key_id,
      order_id: order.order_id,
      amount: String(order.amount_paise),
      currency: 'INR',
      name: 'GST Billing Pro',
      description: `${plan.months} months`,
      prefill: email ? { email } : {},
      theme: { color: colors.primary },
    });
    proof = {
      razorpay_order_id: paid.razorpay_order_id,
      razorpay_payment_id: paid.razorpay_payment_id,
      razorpay_signature: paid.razorpay_signature,
    };
  } catch (e) {
    if (e instanceof ApiError) return e.status === 0 ? 'offline' : 'failed';
    const { code, description } = (e ?? {}) as { code?: number; description?: string };
    return code === 2 || /cancel/i.test(description ?? '') ? 'cancelled' : 'failed';
  }
  // The money is paid. From here on nothing may end in "try again".
  await save(PENDING_KEY, { userId, proof });
  for (let i = 0; i < 3; i++) {
    try {
      await setMember(userId, await call<Member>('/verify', proof));
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
      return 'paid';
    } catch {
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  return 'confirming';
}
