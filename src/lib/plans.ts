// Plans and limits: pure rules, no network and no phone modules (tests use this file).
//
// The server decides everything (Selection Lab API, routers/gst_app.py):
//   payments_enabled false → the whole app is free; no plan, price or lock is shown.
//   payments_enabled true  → free accounts get a few bills a month and the free designs.
// The switch is in the Selection Lab admin: App Content → GST Billing App.
export type Plan = { id: string; months: number; price_paise: number };

export type PayConfig = {
  payments_enabled: boolean;
  free_bills_per_month: number;
  plans: Plan[];
  support_whatsapp: string;
};

/** Used until the server has been reached once: everything free. */
export const DEFAULT_CONFIG: PayConfig = {
  payments_enabled: false,
  free_bills_per_month: 3,
  plans: [
    { id: 'pro_3m', months: 3, price_paise: 9900 },
    { id: 'pro_6m', months: 6, price_paise: 17900 },
    { id: 'pro_12m', months: 12, price_paise: 34900 },
  ],
  support_whatsapp: '918448493637',
};

export type PlanPayment = {
  order_id: string;
  plan_id: string;
  amount_paise: number;
  payment_id: string | null;
  starts_at: string;
  expires_at: string;
  paid_at: string;
};

export type Member = { expires_at: string | null; payments: PlanPayment[] };

/** 'unknown' = not logged in, or the server has never answered. Nothing is locked then. */
export type PlanStatus = 'pro' | 'free' | 'unknown';

const after = (iso: string | null | undefined, now: number) => !!iso && new Date(iso).getTime() > now;

export function planStatus(config: PayConfig, member: Member | null, now: number): PlanStatus {
  if (!config.payments_enabled) return 'pro';
  if (!member) return 'unknown';
  return after(member.expires_at, now) ? 'pro' : 'free';
}

/** Restoring deleted bills comes only with the 12-month plan. */
export function hasYearly(config: PayConfig, member: Member | null, now: number): boolean {
  if (!config.payments_enabled) return true;
  if (!member) return false;
  const yearly = new Set(config.plans.filter((p) => p.months >= 12).map((p) => p.id));
  return member.payments.some((p) => yearly.has(p.plan_id) && after(p.expires_at, now));
}

export function canCreateBill(config: PayConfig, status: PlanStatus, billsUsed: number): boolean {
  return status !== 'free' || billsUsed < config.free_bills_per_month;
}

/** Whole % saved against paying for the shortest plan again and again. 0 for that plan itself. */
export function savePercent(plan: Plan, plans: Plan[]): number {
  const base = plans.reduce((a, b) => (b.months < a.months ? b : a), plan);
  const same = (base.price_paise * plan.months) / base.months;
  return Math.max(0, Math.floor((1 - plan.price_paise / same) * 100));
}

/** First moment of this calendar month on this phone, as the UTC text used in created_at. */
export function monthStartISO(now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

/**
 * Sale bills made on or after `sinceISO`, in every business of this account.
 * Counted by when the bill was made, not by the date written on it, and with
 * deleted and cancelled bills too: otherwise an old bill date, or deleting a
 * bill after sending it, would give unlimited free bills.
 */
export async function countBillsMade(
  db: { getFirstAsync<T>(sql: string, ...params: string[]): Promise<T | null> },
  sinceISO: string,
): Promise<number> {
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM invoices
     WHERE kind = 'invoice' AND doc_type IN ('tax_invoice', 'bill_of_supply') AND created_at >= ?`,
    sinceISO,
  );
  return row?.c ?? 0;
}
