// Daybook — read-only money log for a day or a range.
//
// Money IN  = payments received (including cash sales paid on the spot).
// Money OUT = payments made (suppliers, refunds) + expenses.
// Sales and purchases are listed as well, but a bill is not money: it counts
// only when it is paid, so nothing is ever counted twice.
//
// Purchases saved before payment tracking (on_account = 0) have no payment
// entry; they are taken as paid on the purchase date.
//
// Split payments: one payment can be spread over several bills as rows sharing
// a group_id. Grouping by COALESCE(group_id, id) shows it once.
import type { SQLiteDatabase } from 'expo-sqlite';
import { Expense, listExpenses } from './expenses';

export type DaybookSale = { id: string; invoice_no: string; party_name: string; total_paise: number };

export type DaybookPayment = {
  id: string; // group key: group_id, or the row id for single payments
  party_name: string | null;
  mode: string;
  amount_paise: number;
  note: string | null;
};

export type DaybookPurchase = {
  id: string;
  bill_no: string | null;
  party_name: string | null;
  total_paise: number;
  note: string | null;
  on_account: number;
};

export type Daybook = {
  sales: DaybookSale[];
  paymentsIn: DaybookPayment[];
  paymentsOut: DaybookPayment[];
  expenses: Expense[];
  purchases: DaybookPurchase[];
  totalIn: number;
  totalOut: number;
  net: number;
};

const sum = (xs: { amount_paise?: number; total_paise?: number }[]): number =>
  xs.reduce((a, x) => a + (x.total_paise ?? x.amount_paise ?? 0), 0);

async function listPayments(
  db: SQLiteDatabase,
  businessId: string,
  direction: 'in' | 'out',
  from: string,
  to: string,
): Promise<DaybookPayment[]> {
  return db.getAllAsync<DaybookPayment>(
    `SELECT g.gid AS id, COALESCE(pa.name, i.party_name, pu.party_name) AS party_name, g.mode, g.amount_paise, g.note
     FROM (
       SELECT COALESCE(group_id, id) AS gid,
              MAX(party_id) AS party_id,
              MAX(invoice_id) AS invoice_id,
              MAX(purchase_id) AS purchase_id,
              MAX(mode) AS mode,
              SUM(amount_paise) AS amount_paise,
              MAX(notes) AS note,
              MIN(created_at) AS first_at
       FROM payments
       WHERE business_id = ? AND direction = ? AND deleted_at IS NULL AND paid_on >= ? AND paid_on <= ?
       GROUP BY gid
     ) g
     LEFT JOIN parties pa ON pa.id = g.party_id
     LEFT JOIN invoices i ON i.id = g.invoice_id
     LEFT JOIN purchases pu ON pu.id = g.purchase_id
     ORDER BY g.first_at`,
    businessId,
    direction,
    from,
    to,
  );
}

/** Daybook for an inclusive YYYY-MM-DD range. For one day pass the same date twice. */
export async function getDaybook(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string = from,
): Promise<Daybook> {
  const sales = await db.getAllAsync<DaybookSale>(
    `SELECT id, invoice_no, party_name, total_paise
     FROM invoices
     WHERE business_id = ? AND kind = 'invoice' AND doc_type IN ('tax_invoice', 'bill_of_supply')
       AND deleted_at IS NULL AND cancelled_at IS NULL AND invoice_date >= ? AND invoice_date <= ?
     ORDER BY invoice_date DESC, created_at`,
    businessId,
    from,
    to,
  );
  const purchases = await db.getAllAsync<DaybookPurchase>(
    `SELECT id, supplier_bill_no AS bill_no, party_name, total_paise, note, on_account
     FROM purchases
     WHERE business_id = ? AND kind = 'purchase' AND deleted_at IS NULL
       AND purchase_date >= ? AND purchase_date <= ?
     ORDER BY purchase_date DESC, created_at`,
    businessId,
    from,
    to,
  );
  const paymentsIn = await listPayments(db, businessId, 'in', from, to);
  const paymentsOut = await listPayments(db, businessId, 'out', from, to);
  const expenses = await listExpenses(db, businessId, from, to);

  const totalIn = sum(paymentsIn);
  const totalOut = sum(paymentsOut) + sum(expenses) + sum(purchases.filter((p) => p.on_account === 0));
  return { sales, paymentsIn, paymentsOut, expenses, purchases, totalIn, totalOut, net: totalIn - totalOut };
}
