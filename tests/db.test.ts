import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBusiness } from '../src/db/businesses';
import * as C from '../src/db/challans';
import { getDaybook } from '../src/db/daybook';
import * as I from '../src/db/invoices';
import * as It from '../src/db/items';
import { migrateDb } from '../src/db/migrations';
import * as Pa from '../src/db/parties';
import * as P from '../src/db/purchases';
import * as Q from '../src/db/quotations';
import * as Re from '../src/db/restore';
import { getAlertCounts } from '../src/lib/alerts';
import { calcBill } from '../src/lib/gst';
import { fetchGstr1Rows } from '../src/lib/gstr1';
import * as G from '../src/lib/gstr1json';
import * as Pl from '../src/lib/plans';
import * as Rp from '../src/lib/reports';
import { searchEverything } from '../src/db/search';
import { buildDoc } from '../src/pdf/data';
import { renderInvoiceHtml, TEMPLATES } from '../src/pdf/templates';
import { buildTallyVouchers, fetchTallyDocs } from '../src/lib/tally';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = '2026-12-20';
const GSTIN = '07AAAAA0000A1Z4';
const M = ['2026-12-01', '2026-12-31'] as const;

function open(): any {
  const d = new DatabaseSync(':memory:');
  const f = (p: any[]) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);
  return {
    execAsync: async (s: string) => d.exec(s),
    runAsync: async (s: string, ...p: any[]) => d.prepare(s).run(...f(p)),
    getFirstAsync: async (s: string, ...p: any[]) => d.prepare(s).get(...f(p)) ?? null,
    getAllAsync: async (s: string, ...p: any[]) => d.prepare(s).all(...f(p)),
    withTransactionAsync: async (fn: () => Promise<void>) => {
      d.exec('BEGIN');
      try {
        await fn();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

async function setup() {
  const db = open();
  await migrateDb(db);
  const biz = await createBusiness(db, 'u', {
    name: 'Shop', phone: null, gstRegistered: true, gstin: GSTIN, pan: null, stateCode: '07',
    address: null, city: null, pincode: null, businessType: 'retail',
  });
  // ₹1,180 including 18% GST; costs ₹500; 100 kg in stock.
  const item = await It.createItem(db, biz, {
    name: 'R-32', itemType: 'product', unit: 'KG', salesPricePaise: 118000, salesPriceWithTax: true,
    purchasePricePaise: 50000, gstRate: 18, hsn: '3827', openingStock: 100, lowStockQty: null,
  });
  const mk = (name: string, opening = 0) =>
    Pa.createParty(db, biz, {
      name, phone: null, partyType: 'customer', gstin: null, stateCode: '07', billingAddress: null,
      shippingAddress: null, sameShipping: true, openingBalancePaise: opening,
    });
  return { db, biz, item, mk, party: await mk('Party') };
}
type S = Awaited<ReturnType<typeof setup>>;

const stock = async (s: S) => (await It.getItem(s.db, s.item))!.stock_qty;
const line = (s: S, qty: number, o: any = {}): any => ({
  itemId: s.item, itemType: 'product', name: 'R-32', hsn: '3827', unit: 'KG', qty, ratePaise: 118000,
  rateWithTax: true, discountType: 'pct', discountValue: 0, gstRate: 18, ...o,
});
const draft = (partyId: string | null, o: any = {}): any => ({
  docType: 'tax_invoice', invoiceDate: DAY, dueDate: null, partyId, partyName: 'Party', partyPhone: null,
  partyGstin: null, partyStateCode: '07', billingAddress: null, shippingAddress: null, placeOfSupply: '07',
  isIgst: false, chargesLabel: null, roundOff: true, poNo: null, vehicleNo: null, notes: null,
  receivedPaise: 0, paymentMode: 'cash', ...o,
});
async function bill(s: S, partyId: string | null, qty = 1, o: any = {}, x: any = {}) {
  const d = draft(partyId, o);
  const lines = [line(s, qty)];
  const totals = calcBill(lines, {
    applyGst: d.docType !== 'bill_of_supply', isIgst: d.isIgst,
    chargesPaise: x.charges ?? 0, chargesGstRate: x.chargesGstRate, roundOff: true,
  });
  return I.saveInvoice(s.db, { businessId: s.biz, invoiceId: null, prefix: 'INV', lines, totals, draft: d, ...x });
}
async function creditNote(s: S, billId: string, o: any = {}, qty = 1) {
  const inv = (await I.getInvoice(s.db, billId))!.invoice;
  const lines = [line(s, qty)];
  const totals = calcBill(lines, { applyGst: true, isIgst: inv.is_igst === 1, chargesPaise: 0, roundOff: true });
  return I.saveInvoice(s.db, {
    businessId: s.biz, invoiceId: null, prefix: 'CN', kind: 'credit_note',
    refInvoice: { id: inv.id, no: inv.invoice_no }, lines, totals, draft: draft(inv.party_id, o),
  });
}
const get = async (s: S, id: string) => (await I.getInvoice(s.db, id))!.invoice;
const opts = (s: S) => ({ businessId: s.biz, prefix: 'INV', gstRegistered: true, stateCode: '07' });
const bal = (s: S, id = s.party) => Pa.getPartyBalance(s.db, id);
const pLine = (s: S, qty: number, o: any = {}): any => ({
  itemId: s.item, itemType: 'product', name: 'R-32', unit: 'KG', qty, ratePaise: 50000, hsn: '3827', gstRate: 18, ...o,
});
const buy = (s: S, qty: number, o: any = {}) =>
  P.savePurchase(s.db, {
    businessId: s.biz, purchaseId: null, purchaseDate: DAY, partyId: s.party, partyName: 'Party',
    supplierBillNo: 'S-77', note: null, lines: [pLine(s, qty)], ...o,
  });
const challan = async (s: S, qty: number, l: any = {}) => {
  const lines = [line(s, qty, { gstRate: 0, ...l })];
  const totals = calcBill(lines, { applyGst: false, isIgst: false, chargesPaise: 0, roundOff: true });
  return C.saveChallan(s.db, { businessId: s.biz, challanId: null, draft: draft(s.party), lines, totals });
};

// ---------------------------------------------------------------- challans
test('challan → bill keeps a GST-inclusive price, also for challans from older versions', async () => {
  for (const flag of [true, false]) {
    const s = await setup();
    const b = await C.convertChallanToBill(s.db, { ...opts(s), challanId: await challan(s, 5, { rateWithTax: flag }) });
    assert.equal((await get(s, b)).total_paise, 590000);
  }
});

test('challan and its bill are one delivery for stock', async () => {
  const s = await setup();
  const c = await challan(s, 5);
  const b = await C.convertChallanToBill(s.db, { ...opts(s), challanId: c });
  assert.equal(await stock(s), 95);
  await I.cancelInvoice(s.db, b);
  assert.equal(await stock(s), 95, 'goods are still out on the challan');
  const b2 = await C.convertChallanToBill(s.db, { ...opts(s), challanId: c });
  assert.notEqual(b2, b, 'a new bill can be made after a cancel');
  assert.equal(await stock(s), 95);
  assert.equal(await C.convertChallanToBill(s.db, { ...opts(s), challanId: c }), b2, 'never two live bills');
  await I.cancelInvoice(s.db, c);
  assert.equal(await stock(s), 95, 'the bill still holds the goods out');
  await I.cancelInvoice(s.db, b2);
  assert.equal(await stock(s), 100);
  await Re.uncancelInvoice(s.db, c);
  assert.equal(await stock(s), 95);
  await Re.uncancelInvoice(s.db, b2);
  assert.equal(await stock(s), 95);
});

test('a challan that became a bill cannot be edited', async () => {
  const s = await setup();
  const c = await challan(s, 5);
  await C.convertChallanToBill(s.db, { ...opts(s), challanId: c });
  const lines = [line(s, 7)];
  const totals = calcBill(lines, { applyGst: false, isIgst: false, chargesPaise: 0, roundOff: true });
  await assert.rejects(
    C.saveChallan(s.db, { businessId: s.biz, challanId: c, draft: draft(s.party), lines, totals }),
    { message: C.CHALLAN_HAS_BILL },
  );
  assert.equal(await stock(s), 95);
});

test('quotation can be billed again after its bill is cancelled', async () => {
  const s = await setup();
  const lines = [line(s, 1)];
  const totals = calcBill(lines, { applyGst: true, isIgst: false, chargesPaise: 0, roundOff: true });
  const q = await Q.saveQuotation(s.db, {
    businessId: s.biz, quotationId: null, draft: draft(s.party, { docType: 'quotation' }), lines, totals,
  });
  const b = await Q.convertQuotationToBill(s.db, { ...opts(s), quotationId: q });
  await I.cancelInvoice(s.db, b);
  assert.equal(await stock(s), 100);
  assert.notEqual(await Q.convertQuotationToBill(s.db, { ...opts(s), quotationId: q }), b);
});

// ---------------------------------------------------------------- recycle bin
test('restoring an edited purchase brings back only its latest lines and its payment', async () => {
  const s = await setup();
  const id = await buy(s, 10, { paidPaise: 100000 });
  await buy(s, 12, { purchaseId: id, paidPaise: 200000 });
  assert.equal(await stock(s), 112);
  const before = await bal(s);
  // Old lines are told apart by when they were removed; nobody deletes in the same millisecond.
  await new Promise((r) => setTimeout(r, 5));
  await P.deletePurchase(s.db, id);
  assert.equal(await stock(s), 100);
  assert.equal(await bal(s), 0);
  await Re.restorePurchase(s.db, id);
  assert.equal(await stock(s), 112);
  const p = (await P.getPurchase(s.db, id))!;
  assert.equal(p.lines.length, 1);
  assert.equal(p.purchase.paid_paise, 200000);
  assert.equal(await bal(s), before);
});

test('restoring a purchase return takes stock out again', async () => {
  const s = await setup();
  const id = await P.createPurchaseReturn(s.db, {
    businessId: s.biz, purchaseDate: DAY, partyId: s.party, partyName: 'Party', supplierBillNo: null, note: null,
    lines: [pLine(s, 5)],
  });
  assert.equal(await stock(s), 95);
  await P.deletePurchase(s.db, id);
  await Re.restorePurchase(s.db, id);
  assert.equal(await stock(s), 95);
});

// ---------------------------------------------------------------- advance
test('an advance goes on the next bill, split and shown once', async () => {
  const s = await setup();
  await I.recordPayment(s.db, {
    businessId: s.biz, partyId: s.party, invoiceId: null, direction: 'in', amountPaise: 200000, mode: 'cash', paidOn: DAY, notes: null,
  });
  assert.equal(await I.advanceAvailable(s.db, s.party), 200000);
  const b = await bill(s, s.party, 1, { dueDate: DAY });
  assert.equal((await get(s, b)).status, 'paid');
  assert.equal(await I.advanceAvailable(s.db, s.party), 82000);
  assert.equal(await bal(s), -82000);
  assert.equal((await getAlertCounts(s.db, s.biz, '2026-12-27')).overdueCount, 0);
  const led = await I.partyLedger(s.db, s.party);
  assert.equal(led.filter((e) => e.type === 'payment_in').length, 1);
  assert.equal(led[led.length - 1].balance_paise, -82000);
  assert.equal((await getDaybook(s.db, s.biz, DAY)).totalIn, 200000);
  const b2 = await bill(s, s.party, 1);
  assert.equal((await get(s, b2)).received_paise, 82000);
  assert.equal((await get(s, b2)).status, 'partial');
});

test('money that settles an old opening balance is not an advance', async () => {
  const s = await setup();
  const old = await s.mk('Old', 100000);
  await I.recordPayment(s.db, {
    businessId: s.biz, partyId: old, invoiceId: null, direction: 'in', amountPaise: 100000, mode: 'cash', paidOn: DAY, notes: null,
  });
  assert.equal((await get(s, await bill(s, old))).status, 'unpaid');
  assert.equal(await bal(s, old), 118000);
});

test('settleAdvance clears bills left unpaid by older versions; opting out works', async () => {
  const s = await setup();
  await I.recordPayment(s.db, {
    businessId: s.biz, partyId: s.party, invoiceId: null, direction: 'in', amountPaise: 150000, mode: 'upi', paidOn: DAY, notes: null,
  });
  const a = await bill(s, s.party, 1, {}, { useAdvance: false });
  const b = await bill(s, s.party, 1, {}, { useAdvance: false });
  assert.equal((await get(s, a)).status, 'unpaid');
  assert.equal(await I.settleAdvance(s.db, s.party), 150000);
  assert.equal((await get(s, a)).status, 'paid');
  assert.equal((await get(s, b)).received_paise, 32000);
  assert.equal(await I.settleAdvance(s.db, s.party), 0);
});

// ---------------------------------------------------------------- purchases
test('purchase: GST, supplier balance, part payment, then payment out', async () => {
  const s = await setup();
  const id = await buy(s, 2, { tax: { withGst: true, isIgst: false, roundOff: false }, paidPaise: 18000, paymentMode: 'upi' });
  const p = (await P.getPurchase(s.db, id))!.purchase;
  assert.deepEqual([p.taxable_paise, p.cgst_paise, p.sgst_paise, p.total_paise], [100000, 9000, 9000, 118000]);
  assert.equal(await bal(s), -100000);
  await I.recordPayment(s.db, {
    businessId: s.biz, partyId: s.party, invoiceId: null, direction: 'out', amountPaise: 120000, mode: 'cash', paidOn: DAY, notes: null,
  });
  assert.equal((await P.getPurchase(s.db, id))!.purchase.paid_paise, 118000);
  assert.equal(await bal(s), 20000);
  const led = await I.partyLedger(s.db, s.party);
  assert.equal(led[led.length - 1].balance_paise, 20000);
  const t = await Rp.inputTaxSummary(s.db, s.biz, ...M);
  assert.equal(t.cgstPaise + t.sgstPaise, 18000);
});

test('purchases saved before this version do not change any balance', async () => {
  const s = await setup();
  await s.db.runAsync(
    `INSERT INTO purchases (id, business_id, purchase_date, party_id, party_name, total_paise, created_at, updated_at)
     VALUES ('old', ?, ?, ?, 'Party', 70000, ?, ?)`, s.biz, DAY, s.party, DAY, DAY);
  assert.equal(await bal(s), 0);
  assert.equal((await getDaybook(s.db, s.biz, DAY)).totalOut, 70000);
});

// ---------------------------------------------------------------- daybook, home, lists
test('daybook counts money once, both ways', async () => {
  const s = await setup();
  await bill(s, null, 1, { receivedPaise: 118000 });
  await bill(s, s.party, 1);
  await buy(s, 1, { paidPaise: 50000 });
  const d = await getDaybook(s.db, s.biz, DAY);
  assert.deepEqual([d.totalIn, d.totalOut, d.net], [118000, 50000, 68000]);
  assert.equal(d.purchases[0].bill_no, 'S-77');
  assert.equal(d.paymentsOut.length, 1);
});

test('home, bills list, search and paging', async () => {
  const s = await setup();
  await bill(s, s.party, 1, { dueDate: '2026-12-22' });
  for (let i = 0; i < 8; i++) {
    const lines = [line(s, 1)];
    const totals = calcBill(lines, { applyGst: true, isIgst: false, chargesPaise: 0, roundOff: true });
    await Q.saveQuotation(s.db, { businessId: s.biz, quotationId: null, draft: draft(s.party, { docType: 'quotation' }), lines, totals });
  }
  await challan(s, 1);
  assert.equal((await I.recentBills(s.db, s.biz, 5)).length, 1);
  for (let i = 0; i < 600; i++)
    await s.db.runAsync(
      `INSERT INTO invoices (id,business_id,prefix,fy,seq,invoice_no,invoice_date,party_name,place_of_supply,total_paise,created_at,updated_at)
       VALUES (?,?,'X','26-27',?,?,?,?,'07',100,?,?)`, `x${i}`, s.biz, i, `X/${i}`, '2026-12-25', i === 3 ? '50% Off_Shop' : 'Q', DAY, DAY);
  const q = { filter: 'all' as const, today: '2026-12-27' };
  assert.equal((await I.billTotals(s.db, s.biz, q)).count, 601);
  assert.equal((await I.searchBills(s.db, s.biz, q, 100, 600)).length, 1);
  assert.equal((await I.searchBills(s.db, s.biz, { ...q, search: '0% off_' }, 100)).length, 1);
  assert.equal((await I.searchBills(s.db, s.biz, { ...q, filter: 'overdue' }, 100)).length, 1);
  assert.equal((await I.searchBills(s.db, s.biz, { ...q, filter: 'quotation' }, 100)).length, 8);
  assert.equal((await I.billTotals(s.db, s.biz, { ...q, filter: 'overdue' })).due, 118000);
});

test('sales are net of returns, and profit leaves GST out', async () => {
  const s = await setup();
  const b = await bill(s, s.party, 3);
  await creditNote(s, b);
  const r = await Rp.salesSummary(s.db, s.biz, ...M);
  assert.deepEqual([r.totalPaise, r.taxPaise, r.taxablePaise, r.count], [236000, 36000, 200000, 1]);
  const g = await Rp.gstSummary(s.db, s.biz, ...M);
  assert.deepEqual([g[0].taxablePaise, g[0].cgstPaise + g[0].sgstPaise], [200000, 36000]);
  assert.equal((await Rp.profitEstimate(s.db, s.biz, ...M)).profitPaise, 100000);
});

// ---------------------------------------------------------------- GST on charges
test('GST on freight is opt-in and reaches every report', async () => {
  const s = await setup();
  assert.equal((await get(s, await bill(s, null, 1, {}, { charges: 50000 }))).total_paise, 168000);
  const inv = await get(s, await bill(s, null, 1, {}, { charges: 50000, chargesGstRate: 18 }));
  assert.equal(inv.total_paise, 177000);
  assert.equal(inv.cgst_paise + inv.sgst_paise, 27000);
  const j: any = await G.fetchGstr1Json(s.db, s.biz, '122026');
  assert.deepEqual([j.b2cs[0].txval, j.b2cs[0].camt], [2500, 225]);
  assert.deepEqual([j.hsn.hsn_b2c[0].txval, j.hsn.hsn_b2c[0].qty], [2500, 2]);
  assert.equal((await Rp.gstSummary(s.db, s.biz, ...M))[0].taxablePaise, 250000);
  assert.equal((await Rp.salesSummary(s.db, s.biz, ...M)).taxablePaise, 250000);
  assert.equal((await fetchGstr1Rows(s.db, s.biz, ...M)).reduce((a, r) => a + r.taxablePaise, 0), 250000);
});

// ---------------------------------------------------------------- GSTR-1 and Tally
test('GSTR-1: HSN split, small credit notes netted, number ranges by value', async () => {
  const s = await setup();
  for (let i = 0; i < 12; i++) await bill(s, null);
  await bill(s, s.party, 1, { partyGstin: GSTIN });
  const small = await bill(s, null);
  await creditNote(s, small);
  const j: any = await G.fetchGstr1Json(s.db, s.biz, '122026');
  assert.equal(j.b2cs[0].txval, 12000);
  assert.equal(j.cdnur, undefined);
  assert.equal(j.hsn.data, undefined);
  assert.equal(j.hsn.hsn_b2b[0].txval, 1000);
  assert.equal(j.hsn.hsn_b2c[0].txval, 12000);
  assert.equal(j.hsn.hsn_b2c[0].qty, 12);
  const d = j.doc_issue.doc_det[0].docs;
  assert.deepEqual([d.length, d[0].from, d[0].to, d[0].totnum], [1, 'INV/26-27/1', 'INV/26-27/14', 14]);
  assert.ok((await G.fetchGstr1Json(s.db, s.biz, '042025')) === null);
});

test('GSTR-1: credit note on a big inter-state sale uses the flat B2CL format', async () => {
  const s = await setup();
  const igst = { isIgst: true, placeOfSupply: '09', partyStateCode: '09' };
  await creditNote(s, await bill(s, null, 90, igst), igst);
  const j: any = await G.fetchGstr1Json(s.db, s.biz, '122026');
  assert.equal(j.b2cl.length, 1);
  assert.equal(j.b2cs, undefined);
  assert.equal(j.cdnur[0].typ, 'B2CL');
  assert.equal(j.cdnur[0].nt, undefined);
  assert.equal(j.cdnur[0].itms[0].itm_det.iamt, 180);
});

test('GSTR-1: gaps in numbers start a new range', () => {
  const rows = ['A/1', 'A/2', 'A/10', 'A/9', 'B/1'].map((n) => ({ kind: 'invoice', invoice_no: n, cancelled: n === 'A/2' ? 1 : 0 }));
  const d: any = G.buildDocIssue(rows).doc_det[0];
  assert.deepEqual(d.docs.map((x: any) => [x.from, x.to, x.totnum, x.cancel]), [['A/1', 'A/2', 2, 1], ['A/9', 'A/10', 2, 0], ['B/1', 'B/1', 1, 0]]);
});

test('Tally gets real bills only, with input tax on purchases', async () => {
  const s = await setup();
  await bill(s, s.party);
  await challan(s, 1);
  await buy(s, 1, { supplierBillNo: null, tax: { withGst: true, isIgst: false, roundOff: false } });
  await buy(s, 1, { supplierBillNo: null });
  const { vouchers, skipped } = buildTallyVouchers(await fetchTallyDocs(s.db, s.biz, ...M));
  assert.equal(skipped, 0);
  assert.equal(vouchers.filter((v) => v.type === 'Sales').length, 1);
  const pur = vouchers.filter((v) => v.type === 'Purchase');
  assert.equal(new Set(pur.map((v) => v.id)).size, 2);
  assert.deepEqual(pur[0].legs.map((l) => l.ledger), ['Party', 'Purchase', 'CGST', 'SGST']);
});

// ---------------------------------------------------------------- bill numbers
test('bill number can be changed; duplicates are refused without side effects', async () => {
  const s = await setup();
  await bill(s, s.party);
  const b = await bill(s, s.party);
  const lines = [line(s, 2)];
  const totals = calcBill(lines, { applyGst: true, isIgst: false, chargesPaise: 0, roundOff: true });
  const edit = (invoiceNo: string) =>
    I.saveInvoice(s.db, { businessId: s.biz, invoiceId: b, prefix: 'INV', invoiceNo, lines, totals, draft: draft(s.party) });
  await assert.rejects(edit('INV/26-27/1'), { message: I.DUPLICATE_INVOICE_NO });
  assert.equal(await stock(s), 98);
  await edit('INV/26-27/20');
  assert.equal((await I.nextInvoiceNo(s.db, s.biz, 'INV', DAY)).invoiceNo, 'INV/26-27/21');
});

// ---------------------------------------------------------------- lists and search
test('search finds parties, bills and items, and treats % as plain text', async () => {
  const s = await setup();
  const shop = await s.mk('Gupta Cooling');
  await bill(s, shop, 1, { partyName: 'Gupta Cooling', vehicleNo: 'DL01AB1234' });
  const r = await searchEverything(s.db, s.biz, 'gupta');
  assert.deepEqual([r.parties.length, r.bills.length, r.items.length], [1, 1, 0]);
  assert.equal(r.parties[0].balance_paise, 118000);
  assert.equal((await searchEverything(s.db, s.biz, '1234')).bills.length, 1);
  assert.equal((await searchEverything(s.db, s.biz, '3827')).items.length, 1);
  assert.deepEqual(await searchEverything(s.db, s.biz, '%'), { parties: [], bills: [], items: [] });
});

test('recently billed parties come first', async () => {
  const s = await setup();
  const other = await s.mk('Other');
  await bill(s, s.party);
  await new Promise((r) => setTimeout(r, 5));
  await bill(s, other);
  assert.deepEqual(await Pa.recentPartyIds(s.db, s.biz), [other, s.party]);
});

test('a challan counts as converted only while its bill stands', async () => {
  const s = await setup();
  const dc = await challan(s, 1);
  const b = await C.convertChallanToBill(s.db, { ...opts(s), challanId: dc });
  assert.ok((await C.listChallans(s.db, s.biz))[0].ref_invoice_no);
  await I.cancelInvoice(s.db, b);
  assert.equal((await C.listChallans(s.db, s.biz))[0].ref_invoice_no, null);
});

test('grid bill gives HSN and tax enough room, and shrinks text only for very long amounts', async () => {
  const s = await setup();
  const id = await bill(s, s.party, 25);
  const { invoice, lines } = (await I.getInvoice(s.db, id))!;
  const biz = (await s.db.getFirstAsync('SELECT * FROM businesses WHERE id = ?', s.biz)) as never;
  const layout = (k: number) => {
    const big = { ...invoice, total_paise: invoice.total_paise * k, cgst_paise: invoice.cgst_paise * k, sgst_paise: invoice.sgst_paise * k };
    const ls = lines.map((l) => ({ ...l, hsn: '29037100', tax_paise: l.tax_paise * k, amount_paise: l.amount_paise * k, rate_paise: l.rate_paise * k }));
    const grid = renderInvoiceHtml(buildDoc(biz, big, ls, { isPro: true }), 'advance');
    const widths = [...grid.match(/<colgroup>(.*?)<\/colgroup>/)![1].matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
    return { widths, font: Number(grid.match(/class="grow" style="font-size:([\d.]+)px/)![1]) };
  };
  const normal = layout(1);
  assert.equal(normal.font, 11);
  assert.ok(normal.widths[2] > 10, `HSN column is ${normal.widths[2]}%`);
  assert.ok(Math.abs(normal.widths.reduce((a, b) => a + b, 0) - 100) < 0.1);
  const huge = layout(100000);
  assert.ok(huge.font < 11 && huge.font >= 8);
  assert.ok(huge.widths[1] >= 20, 'item name keeps its room');
});

test('every bill design prints, and CGST per item adds up to the bill to the paisa', async () => {
  const s = await setup();
  const id = await bill(s, s.party, 1);
  const { invoice, lines } = (await I.getInvoice(s.db, id))!;
  const biz = (await s.db.getFirstAsync('SELECT * FROM businesses WHERE id = ?', s.biz)) as never;
  // Odd paise on purpose: halving each line alone would drift.
  const odd = [101, 333, 77, 5].map((tax, i) => ({ ...lines[0], id: `x${i}`, tax_paise: tax }));
  const doc = buildDoc(biz, invoice, odd, { isPro: true });
  const paise = (x: string) => Math.round(Number(x.replace(/,/g, '')) * 100);
  const cgst = doc.lines.reduce((n, l) => n + paise(l.cgst), 0);
  const sgst = doc.lines.reduce((n, l) => n + paise(l.sgst), 0);
  assert.equal(cgst, Math.round(516 / 2));
  assert.equal(cgst + sgst, 516);
  assert.equal(paise(doc.itemTotals.cgst), cgst);
  for (const t of TEMPLATES) {
    const html = renderInvoiceHtml(doc, t.id);
    assert.ok(!/undefined|NaN/.test(html), t.id);
    assert.ok(html.includes('class="page sheet"'), t.id);
    const many = Array.from({ length: 30 }, (_, i) => ({ ...lines[0], id: `m${i}` }));
    assert.ok(renderInvoiceHtml(buildDoc(biz, invoice, many, { isPro: true }), t.id).includes('sheet long"'), t.id);
  }
});

test('plans: free app when payments are off; limits, expiry and saving when on', () => {
  const now = Date.parse('2026-12-28T05:00:00Z');
  const off = Pl.DEFAULT_CONFIG;
  const on = { ...off, payments_enabled: true };
  const pay = (plan_id: string, expires_at: string) => ({
    order_id: plan_id, plan_id, expires_at, amount_paise: 1, payment_id: 'p', starts_at: '', paid_at: '',
  });
  const none = { expires_at: null, payments: [] };
  assert.equal(off.payments_enabled, false);
  assert.equal(Pl.planStatus(off, none, now), 'pro');
  assert.equal(Pl.hasYearly(off, null, now), true);
  assert.equal(Pl.canCreateBill(off, 'pro', 500), true);

  assert.equal(Pl.planStatus(on, null, now), 'unknown'); // never reached the server: nothing locked
  assert.equal(Pl.canCreateBill(on, 'unknown', 500), true);
  assert.equal(Pl.planStatus(on, none, now), 'free');
  assert.equal(Pl.canCreateBill(on, 'free', 2), true);
  assert.equal(Pl.canCreateBill(on, 'free', 3), false);

  const old = '2026-12-01T00:00:00Z', later = '2027-03-28T05:00:00Z', far = '2028-03-28T05:00:00Z';
  assert.equal(Pl.planStatus(on, { expires_at: old, payments: [pay('pro_3m', old)] }, now), 'free');
  const three = { expires_at: later, payments: [pay('pro_3m', later)] };
  assert.equal(Pl.planStatus(on, three, now), 'pro');
  assert.equal(Pl.hasYearly(on, three, now), false);
  assert.equal(Pl.hasYearly(on, { expires_at: far, payments: [pay('pro_12m', far), pay('pro_3m', later)] }, now), true);
  assert.equal(Pl.hasYearly(on, { expires_at: later, payments: [pay('pro_3m', later), pay('pro_12m', old)] }, now), false);
  assert.deepEqual(on.plans.map((p) => Pl.savePercent(p, on.plans)), [0, 9, 11]);
});

test('free bill count: old dates, deleting and cancelling do not give bills back; quotations are free', async () => {
  const s = await setup();
  const since = Pl.monthStartISO(new Date());
  const n = () => Pl.countBillsMade(s.db as never, since);
  assert.equal(await n(), 0);
  const a = await bill(s, s.party, 1);
  const b = await bill(s, s.party, 1);
  assert.equal(await n(), 2);
  await s.db.runAsync("UPDATE invoices SET invoice_date = '2020-01-01' WHERE id = ?", a);
  await s.db.runAsync('UPDATE invoices SET deleted_at = ? WHERE id = ?', new Date().toISOString(), b);
  assert.equal(await n(), 2);
  await s.db.runAsync("UPDATE invoices SET doc_type = 'quotation' WHERE id = ?", a);
  assert.equal(await n(), 1);
  await s.db.runAsync("UPDATE invoices SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", b);
  assert.equal(await n(), 0); // last month's bills do not count
});
