import type { SQLiteDatabase } from 'expo-sqlite';
import { BillTotals, calcBill, DiscountType, financialYear, invoiceNumber } from '../lib/gst';
import { newId, nowIso } from '../lib/id';
import { markDirty } from '../lib/backup';
import { PaymentMode, refreshPurchasePaid } from './invoices';

export type PurchaseKind = 'purchase' | 'purchase_return';

export type Purchase = {
  id: string;
  business_id: string;
  purchase_date: string; // YYYY-MM-DD
  party_id: string | null;
  party_name: string;
  supplier_bill_no: string | null;
  total_paise: number;
  note: string | null;
  /** 'purchase' for a normal kharid bill, 'purchase_return' for goods sent back. (v10) */
  kind: PurchaseKind;
  /** PR/fy/seq number for purchase returns, e.g. PR/26-27/3. (v10) */
  return_no: string | null;
  /** 1 = counts in the supplier's balance. 0 = saved before payment tracking (v12). */
  on_account: number;
  with_gst: number;
  is_igst: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  round_off: number;
  round_off_paise: number;
  paid_paise: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

/** Number series for purchase returns: PR/26-27/1, PR/26-27/2, … (own sequence per FY). */
export const PURCHASE_RETURN_PREFIX = 'PR';

export type PurchaseLine = {
  id: string;
  purchase_id: string;
  item_id: string | null;
  item_type: 'product' | 'service';
  name: string;
  unit: string;
  qty: number;
  rate_paise: number;
  amount_paise: number;
  hsn: string | null;
  gst_rate: number;
  rate_with_tax: number;
  discount_type: DiscountType;
  discount_value: number;
  taxable_paise: number;
  tax_paise: number;
  sort: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type PurchaseLineDraft = {
  itemId: string | null;
  itemType: 'product' | 'service';
  name: string;
  unit: string;
  qty: number;
  ratePaise: number;
  hsn?: string | null;
  gstRate?: number;
  rateWithTax?: boolean;
  discountType?: DiscountType;
  discountValue?: number;
};

export type PurchaseTax = { withGst: boolean; isIgst: boolean; roundOff: boolean };
const NO_TAX: PurchaseTax = { withGst: false, isIgst: false, roundOff: false };

/** The same maths as a sale bill, so a purchase always matches the supplier's bill. */
export function purchaseTotals(lines: PurchaseLineDraft[], tax: PurchaseTax = NO_TAX): BillTotals {
  return calcBill(
    lines.map((l) => ({
      qty: l.qty,
      ratePaise: l.ratePaise,
      rateWithTax: tax.withGst && !!l.rateWithTax,
      discountType: l.discountType ?? 'pct',
      discountValue: l.discountValue ?? 0,
      gstRate: l.gstRate ?? 0,
    })),
    { applyGst: tax.withGst, isIgst: tax.isIgst, chargesPaise: 0, roundOff: tax.roundOff },
  );
}

async function insertLines(
  db: SQLiteDatabase,
  purchaseId: string,
  lines: PurchaseLineDraft[],
  totals: BillTotals,
  withGst: boolean,
  stockSign: 1 | -1,
  now: string,
): Promise<void> {
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const r = totals.lines[i];
    await db.runAsync(
      `INSERT INTO purchase_items (id, purchase_id, item_id, item_type, name, unit, qty, rate_paise,
        amount_paise, hsn, gst_rate, rate_with_tax, discount_type, discount_value, taxable_paise, tax_paise,
        sort, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(),
      purchaseId,
      l.itemId,
      l.itemType,
      l.name,
      l.unit,
      l.qty,
      l.ratePaise,
      r.amountPaise,
      l.hsn ?? null,
      withGst ? (l.gstRate ?? 0) : 0,
      withGst && l.rateWithTax ? 1 : 0,
      l.discountType ?? 'pct',
      l.discountValue ?? 0,
      r.taxablePaise,
      r.taxPaise,
      i,
      now,
      now,
    );
    if (l.itemId && l.itemType === 'product') await changeStock(db, l.itemId, stockSign * l.qty, now);
  }
}

async function saveTaxFields(db: SQLiteDatabase, id: string, tax: PurchaseTax, totals: BillTotals): Promise<void> {
  await db.runAsync(
    `UPDATE purchases SET on_account = 1, with_gst = ?, is_igst = ?, taxable_paise = ?, cgst_paise = ?,
       sgst_paise = ?, igst_paise = ?, round_off = ?, round_off_paise = ? WHERE id = ?`,
    tax.withGst ? 1 : 0,
    tax.withGst && tax.isIgst ? 1 : 0,
    totals.taxablePaise,
    totals.cgstPaise,
    totals.sgstPaise,
    totals.igstPaise,
    tax.roundOff ? 1 : 0,
    totals.roundOffPaise,
    id,
  );
}

// Stock only moves for products that are linked to an item master row.
async function changeStock(
  db: SQLiteDatabase,
  itemId: string,
  delta: number,
  now: string,
): Promise<void> {
  await db.runAsync(
    `UPDATE items SET stock_qty = stock_qty + ?, updated_at = ? WHERE id = ? AND item_type = 'product'`,
    delta,
    now,
    itemId,
  );
}

/**
 * Creates (purchaseId = null) or updates a purchase bill in one transaction.
 * A purchase brings stock IN (products only, like the sales side does
 * products only), adds what is unpaid to the supplier's balance, and keeps the
 * GST on it for the input-tax report.
 */
export async function savePurchase(
  db: SQLiteDatabase,
  params: {
    businessId: string;
    purchaseId: string | null;
    purchaseDate: string;
    partyId: string | null;
    partyName: string;
    supplierBillNo: string | null;
    note: string | null;
    lines: PurchaseLineDraft[];
    tax?: PurchaseTax;
    /** Paid when the purchase was made. Leave out to keep payments as they are. */
    paidPaise?: number;
    paymentMode?: PaymentMode;
  },
): Promise<string> {
  const { businessId, lines } = params;
  const tax = params.tax ?? NO_TAX;
  const totals = purchaseTotals(lines, tax);
  const totalPaise = totals.totalPaise;
  const now = nowIso();
  const id = params.purchaseId ?? newId();

  await db.withTransactionAsync(async () => {
    if (params.purchaseId) {
      // Undo the old lines' stock, then hide them.
      const old = await db.getAllAsync<{ item_id: string | null; qty: number }>(
        'SELECT item_id, qty FROM purchase_items WHERE purchase_id = ? AND deleted_at IS NULL',
        id,
      );
      for (const l of old) if (l.item_id) await changeStock(db, l.item_id, -l.qty, now);
      await db.runAsync(
        'UPDATE purchase_items SET deleted_at = ?, updated_at = ? WHERE purchase_id = ? AND deleted_at IS NULL',
        now,
        now,
        id,
      );
    }

    if (params.purchaseId) {
      await db.runAsync(
        `UPDATE purchases SET purchase_date = ?, party_id = ?, party_name = ?, supplier_bill_no = ?,
          total_paise = ?, note = ?, updated_at = ? WHERE id = ?`,
        params.purchaseDate,
        params.partyId,
        params.partyName,
        params.supplierBillNo,
        totalPaise,
        params.note,
        now,
        id,
      );
    } else {
      await db.runAsync(
        `INSERT INTO purchases (id, business_id, purchase_date, party_id, party_name, supplier_bill_no,
          total_paise, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        businessId,
        params.purchaseDate,
        params.partyId,
        params.partyName,
        params.supplierBillNo,
        totalPaise,
        params.note,
        now,
        now,
      );
    }

    await saveTaxFields(db, id, tax, totals);

    // Lines + stock in.
    await insertLines(db, id, lines, totals, tax.withGst, 1, now);

    if (params.paidPaise !== undefined) {
      await setPaidAtPurchase(db, {
        id,
        businessId,
        partyId: params.partyId,
        amountPaise: params.paidPaise,
        mode: params.paymentMode ?? 'cash',
        paidOn: params.purchaseDate,
        now,
      });
    }
    // A changed supplier takes the purchase's payments along.
    await db.runAsync(
      'UPDATE payments SET party_id = ?, updated_at = ? WHERE purchase_id = ? AND party_id IS NOT ?',
      params.partyId,
      now,
      id,
      params.partyId,
    );
    await refreshPurchasePaid(db, id);
  });

  // Cloud backup: mark data as changed (debounced upload, never blocks the UI).
  markDirty(db);
  return id;
}

/** The one payment made together with the purchase (source = 'purchase'). */
async function setPaidAtPurchase(
  db: SQLiteDatabase,
  p: {
    id: string;
    businessId: string;
    partyId: string | null;
    amountPaise: number;
    mode: PaymentMode;
    paidOn: string;
    now: string;
  },
): Promise<void> {
  const old = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM payments WHERE purchase_id = ? AND source = 'purchase' AND deleted_at IS NULL`,
    p.id,
  );
  if (p.amountPaise <= 0) {
    if (old) await db.runAsync('UPDATE payments SET deleted_at = ?, updated_at = ? WHERE id = ?', p.now, p.now, old.id);
    return;
  }
  if (old) {
    await db.runAsync(
      'UPDATE payments SET amount_paise = ?, mode = ?, party_id = ?, paid_on = ?, updated_at = ? WHERE id = ?',
      p.amountPaise,
      p.mode,
      p.partyId,
      p.paidOn,
      p.now,
      old.id,
    );
    return;
  }
  await db.runAsync(
    `INSERT INTO payments (id, business_id, purchase_id, party_id, source, direction, amount_paise, mode, paid_on,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, 'purchase', 'out', ?, ?, ?, ?, ?)`,
    newId(),
    p.businessId,
    p.id,
    p.partyId,
    p.amountPaise,
    p.mode,
    p.paidOn,
    p.now,
    p.now,
  );
}

/** Payment made together with the purchase, if any (for the edit form). */
export async function getPurchasePayment(
  db: SQLiteDatabase,
  purchaseId: string,
): Promise<{ amount_paise: number; mode: PaymentMode } | null> {
  return db.getFirstAsync<{ amount_paise: number; mode: PaymentMode }>(
    `SELECT amount_paise, mode FROM payments WHERE purchase_id = ? AND source = 'purchase' AND deleted_at IS NULL`,
    purchaseId,
  );
}

/**
 * Next purchase-return number: PR/fy/seq. The counter lives in the generic
 * invoice_series table with kind='purchase_return' (one counter per business
 * and FY, advanced on every use). The FY segment comes from the return date.
 */
export async function nextPurchaseReturnNo(
  db: SQLiteDatabase,
  businessId: string,
  isoDate: string,
): Promise<{ fy: string; seq: number; returnNo: string }> {
  const fy = financialYear(isoDate);
  const row = await db.getFirstAsync<{ next_seq: number | null }>(
    `SELECT next_seq FROM invoice_series WHERE business_id = ? AND fy = ? AND kind = 'purchase_return'`,
    businessId,
    fy,
  );
  const seq = row?.next_seq ?? 1;
  return { fy, seq, returnNo: invoiceNumber(PURCHASE_RETURN_PREFIX, fy, seq) };
}

/** Thrown when a purchase-return number is already used. Mirrors DUPLICATE_INVOICE_NO. */
export const DUPLICATE_PURCHASE_RETURN_NO = 'duplicate-purchase-return-no';

/**
 * Creates a purchase return (goods sent back to a supplier). Mirrors
 * savePurchase, but with kind='purchase_return', a PR/fy/seq return number,
 * and stock going OUT (the reverse of a purchase's stock-in). supplier_bill_no
 * is optional. The value comes off what you owe the supplier, and its GST off
 * the input tax.
 */
export async function createPurchaseReturn(
  db: SQLiteDatabase,
  params: {
    businessId: string;
    purchaseDate: string;
    partyId: string | null;
    partyName: string;
    supplierBillNo: string | null;
    note: string | null;
    lines: PurchaseLineDraft[];
    tax?: PurchaseTax;
  },
): Promise<string> {
  const { businessId, lines } = params;
  const tax = params.tax ?? NO_TAX;
  const totals = purchaseTotals(lines, tax);
  const totalPaise = totals.totalPaise;
  const now = nowIso();
  const id = newId();

  const no = await nextPurchaseReturnNo(db, businessId, params.purchaseDate);
  const dup = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM purchases WHERE business_id = ? AND return_no = ? AND id != ?`,
    businessId,
    no.returnNo,
    id,
  );
  if (dup) throw new Error(DUPLICATE_PURCHASE_RETURN_NO);

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO purchases (id, business_id, purchase_date, party_id, party_name, supplier_bill_no,
        total_paise, note, kind, return_no, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'purchase_return', ?, ?, ?)`,
      id,
      businessId,
      params.purchaseDate,
      params.partyId,
      params.partyName,
      params.supplierBillNo,
      totalPaise,
      params.note,
      no.returnNo,
      now,
      now,
    );

    await saveTaxFields(db, id, tax, totals);

    // Lines — stock goes OUT (reverse of a purchase).
    await insertLines(db, id, lines, totals, tax.withGst, -1, now);

    // Advance the PR counter past the number just used.
    await db.runAsync(
      `INSERT INTO invoice_series (business_id, fy, kind, next_seq) VALUES (?, ?, 'purchase_return', ?)
       ON CONFLICT(business_id, fy, kind) DO UPDATE SET next_seq = excluded.next_seq`,
      businessId,
      no.fy,
      no.seq + 1,
    );
  });

  // Cloud backup: mark data as changed (debounced upload, never blocks the UI).
  markDirty(db);
  return id;
}

export async function getPurchase(
  db: SQLiteDatabase,
  id: string,
): Promise<{ purchase: Purchase; lines: PurchaseLine[] } | null> {
  const purchase = await db.getFirstAsync<Purchase>(
    'SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL',
    id,
  );
  if (!purchase) return null;
  const lines = await db.getAllAsync<PurchaseLine>(
    'SELECT * FROM purchase_items WHERE purchase_id = ? AND deleted_at IS NULL ORDER BY sort',
    id,
  );
  return { purchase, lines };
}

export async function listPurchases(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
): Promise<Purchase[]> {
  return db.getAllAsync<Purchase>(
    `SELECT * FROM purchases
     WHERE business_id = ? AND deleted_at IS NULL AND purchase_date >= ? AND purchase_date <= ?
     ORDER BY purchase_date DESC, created_at DESC`,
    businessId,
    from,
    to,
  );
}

/** Sums only real purchases — purchase returns are excluded (they are money-out reversals, not kharid). */
export async function totalPurchases(
  db: SQLiteDatabase,
  businessId: string,
  from: string,
  to: string,
): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(total_paise) AS total FROM purchases
     WHERE business_id = ? AND kind = 'purchase' AND deleted_at IS NULL AND purchase_date >= ? AND purchase_date <= ?`,
    businessId,
    from,
    to,
  );
  return row?.total ?? 0;
}

/** Picks the original-purchase list for the "link purchase" picker: live purchases only. */
export async function linkablePurchases(
  db: SQLiteDatabase,
  businessId: string,
): Promise<{ id: string; party_name: string; purchase_date: string; supplier_bill_no: string | null; total_paise: number }[]> {
  return db.getAllAsync(
    `SELECT id, party_name, purchase_date, supplier_bill_no, total_paise FROM purchases
     WHERE business_id = ? AND kind = 'purchase' AND deleted_at IS NULL
     ORDER BY purchase_date DESC, created_at DESC LIMIT 200`,
    businessId,
  );
}

// Soft delete — the stock movement this purchase made is undone, so the
// current stock stays honest. A purchase added stock (take it back out); a
// purchase return removed stock (put it back in).
export async function deletePurchase(db: SQLiteDatabase, id: string): Promise<void> {
  const now = nowIso();
  const kindRow = await db.getFirstAsync<{ kind: string | null }>(
    'SELECT kind FROM purchases WHERE id = ?',
    id,
  );
  const stockSign = kindRow?.kind === 'purchase_return' ? 1 : -1;
  await db.withTransactionAsync(async () => {
    const old = await db.getAllAsync<{ item_id: string | null; qty: number }>(
      'SELECT item_id, qty FROM purchase_items WHERE purchase_id = ? AND deleted_at IS NULL',
      id,
    );
    for (const l of old) if (l.item_id) await changeStock(db, l.item_id, stockSign * l.qty, now);
    await db.runAsync(
      'UPDATE purchase_items SET deleted_at = ?, updated_at = ? WHERE purchase_id = ? AND deleted_at IS NULL',
      now,
      now,
      id,
    );
    // The payment entered with this purchase goes with it; separate payments
    // to the supplier stay with them as an advance.
    await db.runAsync(
      `UPDATE payments SET deleted_at = ?, updated_at = ?
       WHERE purchase_id = ? AND source = 'purchase' AND deleted_at IS NULL`,
      now,
      now,
      id,
    );
    await db.runAsync(
      'UPDATE payments SET purchase_id = NULL, updated_at = ? WHERE purchase_id = ? AND deleted_at IS NULL',
      now,
      id,
    );
    await db.runAsync('UPDATE purchases SET deleted_at = ?, updated_at = ? WHERE id = ?', now, now, id);
    // Cloud backup: mark data as changed (debounced upload, never blocks the UI).
    markDirty(db);
  });
}
