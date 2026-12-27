import type { SQLiteDatabase } from 'expo-sqlite';
import { InvoiceListRow } from '../db/invoices';
import { formatDate, toIsoDate } from './dates';

export type RangePreset = 'today' | 'week' | 'month' | 'lastMonth';

// Inclusive { from, to } as YYYY-MM-DD. Week starts Monday (India convention).
export function reportRange(preset: RangePreset): { from: string; to: string } {
  const now = new Date();
  const to = toIsoDate(now);
  if (preset === 'today') return { from: to, to };
  if (preset === 'month') {
    return { from: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to };
  }
  if (preset === 'lastMonth') {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: toIsoDate(first), to: toIsoDate(last) };
  }
  const mondayOffset = (now.getDay() + 6) % 7; // 0 = Monday
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);
  return { from: toIsoDate(monday), to };
}

// "26 Sep 2026" or "1 Sep 2026 – 26 Sep 2026".
export function formatRange(from: string, to: string): string {
  return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

// Real sale bills only: invoices (not credit notes), both doc types,
// never cancelled or soft-deleted. Takes a table qualifier because every
// predicate must stay unambiguous when invoices is joined (both invoices
// and invoice_items have a deleted_at column).
const LIVE_SALE = (t: string) =>
  `${t}.kind = 'invoice' AND ${t}.doc_type IN ('tax_invoice', 'bill_of_supply') AND ${t}.cancelled_at IS NULL AND ${t}.deleted_at IS NULL`;

// Sales documents that change turnover: bills (+) and returns (−).
const LIVE_SALE_OR_RETURN = (t: string) =>
  `${t}.kind IN ('invoice', 'credit_note', 'sales_return') AND ${t}.doc_type IN ('tax_invoice', 'bill_of_supply') AND ${t}.cancelled_at IS NULL AND ${t}.deleted_at IS NULL`;
const SIGN = (t: string) => `(CASE WHEN ${t}.kind = 'invoice' THEN 1 ELSE -1 END)`;

/** Sales in a range, less returns. Home and Reports both use this. `count` = bills only. */
export type SalesSummary = {
  totalPaise: number;
  taxPaise: number;
  taxablePaise: number;
  count: number;
};

export async function salesSummary(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
): Promise<SalesSummary> {
  const row = await db.getFirstAsync<SalesSummary>(
    `SELECT COALESCE(SUM(kind = 'invoice'), 0) AS count,
            COALESCE(SUM(${SIGN('invoices')} * total_paise), 0) AS totalPaise,
            COALESCE(SUM(${SIGN('invoices')} * (cgst_paise + sgst_paise + igst_paise)), 0) AS taxPaise,
            COALESCE(SUM(${SIGN('invoices')} * (taxable_paise + CASE WHEN charges_gst_rate > 0 THEN charges_paise ELSE 0 END)), 0) AS taxablePaise
     FROM invoices
     WHERE invoices.business_id = ? AND ${LIVE_SALE_OR_RETURN('invoices')} AND invoices.invoice_date >= ? AND invoices.invoice_date <= ?`,
    businessId,
    from,
    to,
  );
  return row ?? { totalPaise: 0, taxPaise: 0, taxablePaise: 0, count: 0 };
}

export type GstRateRow = {
  rate: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
};

// Per-rate breakup derived from invoice lines. Intra-state tax is split
// evenly into CGST/SGST — the same Math.round(tax / 2) split the bill's
// canonical GST calculation uses, so the report always matches the bill.
// Returns are taken off, and taxed extra charges (freight etc.) are added.
export async function gstSummary(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
): Promise<GstRateRow[]> {
  const rows = await db.getAllAsync<{ rate: number; taxablePaise: number; igstPaise: number; intraTaxPaise: number }>(
    `SELECT rate, SUM(taxable) AS taxablePaise,
            SUM(CASE WHEN is_igst = 1 THEN tax ELSE 0 END) AS igstPaise,
            SUM(CASE WHEN is_igst = 0 THEN tax ELSE 0 END) AS intraTaxPaise
     FROM (
       SELECT li.gst_rate AS rate, i.is_igst AS is_igst,
              ${SIGN('i')} * li.taxable_paise AS taxable, ${SIGN('i')} * li.tax_paise AS tax
       FROM invoice_items li JOIN invoices i ON i.id = li.invoice_id
       WHERE i.business_id = ? AND ${LIVE_SALE_OR_RETURN('i')} AND li.deleted_at IS NULL
         AND i.invoice_date >= ? AND i.invoice_date <= ?
       UNION ALL
       SELECT i.charges_gst_rate, i.is_igst, ${SIGN('i')} * i.charges_paise, ${SIGN('i')} * i.charges_tax_paise
       FROM invoices i
       WHERE i.business_id = ? AND ${LIVE_SALE_OR_RETURN('i')} AND i.charges_gst_rate > 0
         AND i.invoice_date >= ? AND i.invoice_date <= ?
     )
     GROUP BY rate ORDER BY rate`,
    businessId,
    from,
    to,
    businessId,
    from,
    to,
  );
  return rows.map((r) => {
    const cgstPaise = Math.round(r.intraTaxPaise / 2);
    return {
      rate: r.rate,
      taxablePaise: r.taxablePaise,
      cgstPaise,
      sgstPaise: r.intraTaxPaise - cgstPaise,
      igstPaise: r.igstPaise,
    };
  });
}

/** GST paid on purchases (input tax), less purchase returns. */
export type InputTax = { taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number };

export async function inputTaxSummary(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
): Promise<InputTax> {
  const sign = `(CASE WHEN kind = 'purchase_return' THEN -1 ELSE 1 END)`;
  const row = await db.getFirstAsync<InputTax>(
    `SELECT COALESCE(SUM(${sign} * taxable_paise), 0) AS taxablePaise,
            COALESCE(SUM(${sign} * cgst_paise), 0) AS cgstPaise,
            COALESCE(SUM(${sign} * sgst_paise), 0) AS sgstPaise,
            COALESCE(SUM(${sign} * igst_paise), 0) AS igstPaise
     FROM purchases
     WHERE business_id = ? AND with_gst = 1 AND deleted_at IS NULL AND purchase_date >= ? AND purchase_date <= ?`,
    businessId,
    from,
    to,
  );
  return row ?? { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 };
}

/**
 * Estimated profit = sales without GST (less returns) − cost of the goods sold
 * − expenses. Cost uses each item's purchase price; `noCost` counts sold items
 * that have none, so the screen can say the estimate is too high.
 */
export type ProfitEstimate = { salesPaise: number; costPaise: number; expensesPaise: number; profitPaise: number; noCost: number };

export async function profitEstimate(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
): Promise<ProfitEstimate> {
  const row = await db.getFirstAsync<{ sales: number | null; cost: number | null; noCost: number }>(
    `SELECT SUM(${SIGN('i')} * li.taxable_paise) AS sales,
            SUM(${SIGN('i')} * li.qty * COALESCE(it.purchase_price_paise, 0)) AS cost,
            COUNT(DISTINCT CASE WHEN li.item_type = 'product' AND it.purchase_price_paise IS NULL THEN li.name END) AS noCost
     FROM invoice_items li
     JOIN invoices i ON i.id = li.invoice_id
     LEFT JOIN items it ON it.id = li.item_id
     WHERE i.business_id = ? AND ${LIVE_SALE_OR_RETURN('i')} AND li.deleted_at IS NULL
       AND i.invoice_date >= ? AND i.invoice_date <= ?`,
    businessId,
    from,
    to,
  );
  const exp = await db.getFirstAsync<{ total: number | null }>(
    'SELECT SUM(amount_paise) AS total FROM expenses WHERE business_id = ? AND deleted_at IS NULL AND date >= ? AND date <= ?',
    businessId,
    from,
    to,
  );
  const salesPaise = row?.sales ?? 0;
  const costPaise = Math.round(row?.cost ?? 0);
  const expensesPaise = exp?.total ?? 0;
  return { salesPaise, costPaise, expensesPaise, profitPaise: salesPaise - costPaise - expensesPaise, noCost: row?.noCost ?? 0 };
}

export type TopItem = { name: string; qty: number; amountPaise: number };

export async function topItems(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
  limit = 10,
): Promise<TopItem[]> {
  return db.getAllAsync<TopItem>(
    `SELECT li.name AS name,
            COALESCE(SUM(li.qty), 0) AS qty,
            COALESCE(SUM(li.amount_paise), 0) AS amountPaise
     FROM invoice_items li
     JOIN invoices i ON i.id = li.invoice_id
     WHERE i.business_id = ? AND ${LIVE_SALE('i')} AND li.deleted_at IS NULL
       AND i.invoice_date >= ? AND i.invoice_date <= ?
     GROUP BY li.name
     ORDER BY amountPaise DESC
     LIMIT ?`,
    businessId,
    from,
    to,
    limit,
  );
}

export type TopParty = { name: string; amountPaise: number };

export async function topParties(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
  limit = 10,
): Promise<TopParty[]> {
  return db.getAllAsync<TopParty>(
    `SELECT party_name AS name, COALESCE(SUM(total_paise), 0) AS amountPaise
     FROM invoices
     WHERE invoices.business_id = ? AND ${LIVE_SALE('invoices')} AND invoices.invoice_date >= ? AND invoices.invoice_date <= ?
     GROUP BY invoices.party_name
     ORDER BY amountPaise DESC
     LIMIT ?`,
    businessId,
    from,
    to,
    limit,
  );
}

// Money still to collect across all live sale bills (all time).
export async function receivablesTotal(db: SQLiteDatabase, businessId: string): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT COALESCE(SUM(CASE WHEN total_paise - received_paise - credited_paise > 0
                              THEN total_paise - received_paise - credited_paise
                              ELSE 0 END), 0) AS total
     FROM invoices
     WHERE invoices.business_id = ? AND ${LIVE_SALE('invoices')}`,
    businessId,
  );
  return row?.total ?? 0;
}

const BILL_COLS =
  'id, invoice_no, invoice_date, party_name, total_paise, received_paise, credited_paise, status, kind, ref_invoice_no';

export async function billsInRange(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
  limit = 200,
): Promise<InvoiceListRow[]> {
  return db.getAllAsync<InvoiceListRow>(
    `SELECT ${BILL_COLS}
     FROM invoices
     WHERE invoices.business_id = ? AND ${LIVE_SALE('invoices')} AND invoices.invoice_date >= ? AND invoices.invoice_date <= ?
     ORDER BY invoices.invoice_date DESC, invoices.created_at DESC
     LIMIT ?`,
    businessId,
    from,
    to,
    limit,
  );
}
