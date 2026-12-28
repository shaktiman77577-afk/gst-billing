// Pieces every bill design is made of: page frame, party blocks, totals, tax
// table, and the column fitting that keeps numbers on one line.
import { PLAY_STORE_URL } from '../lib/config';
import { Doc } from './data';

const BASE_CSS = `
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Roboto', 'Noto Sans', Arial, sans-serif; font-size: 11px; color: #1f2937; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table { width: 100%; border-collapse: collapse; }
  td, th { vertical-align: top; }
  .r { text-align: right; } .c { text-align: center; }
  .b { font-weight: 700; } .muted { color: #6b7280; } .small { font-size: 9.5px; }
  .nowrap { white-space: nowrap; }
  .logo { max-width: 110px; max-height: 70px; object-fit: contain; }
  .sign { max-width: 150px; max-height: 55px; object-fit: contain; }
  .qr svg { width: 92px; height: 92px; }
  .footer { margin-top: auto; padding-top: 10px; text-align: center; font-size: 9px; color: #9ca3af; }
  .sheet { display: flex; flex-direction: column; min-height: 272mm; }
  .grow { flex: 1; display: flex; flex-direction: column; }
  .grow > table { table-layout: fixed; }
  .grow > table.fillt { flex: 1; }
  /* A bill that can run past one page is laid out as plain blocks. Stretching
     to fill the sheet is only for one-page bills: across pages the browser
     forgets the repeated table heading and prints the totals over the items. */
  .long.sheet, .long .grow { display: block; min-height: 0; }
  .long .fillt { display: none; }
  tr { break-inside: avoid; }
  .page { position: relative; }
  .void { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 110px; font-weight: 900;
    color: rgba(220, 38, 38, 0.16); transform: rotate(-24deg); letter-spacing: 8px; z-index: 10; pointer-events: none; }
`;

/** True when the bill may need a second page. Rather too early than too late. */
function isLong(d: Doc, css: string): boolean {
  // Lines of text the items take: long names wrap, discount and HSN go below.
  const lines = d.lines.reduce((n, l) => n + 1.4 + Math.floor(l.name.length / 30) + (l.discount ? 0.6 : 0), 0);
  return lines > (css.includes('size: A5') ? 7 : 14);
}

function footerHtml(d: Doc): string {
  if (!d.showFooter) return '';
  // Pro: completely clean professional bill — no footer at all (no branding,
  // no logo link, no "Made with" text). Free users keep the branding footer.
  if (d.isPro) return '';
  const link = (inner: string) =>
    `<a href="${PLAY_STORE_URL}" style="color:#9ca3af;text-decoration:none">${inner}</a>`;
  return `<div class="footer">${link('Invoice created using <b>GST Billing</b> · Made with 🤎 in India')}</div>`;
}

export function page(title: string, css: string, body: string, d: Doc): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${title}</title><style>${BASE_CSS}${css}</style></head>
<body><div class="page sheet${isLong(d, css) ? ' long' : ''}">${d.cancelled ? '<div class="void">CANCELLED</div>' : ''}${body}${footerHtml(d)}</div></body></html>`;
}

export function sellerBlock(d: Doc, nameStyle = '') {
  const s = d.seller;
  return `
    <div class="b" style="font-size:17px;${nameStyle}">${s.name}</div>
    ${s.tagline ? `<div class="muted">${s.tagline}</div>` : ''}
    ${s.address ? `<div>${s.address}</div>` : ''}
    <div>${[s.gstin ? `<b>GSTIN:</b> ${s.gstin}` : '', s.pan ? `<b>PAN:</b> ${s.pan}` : ''].filter(Boolean).join(' &nbsp; ')}</div>
    ${s.phone ? `<div><b>Mobile:</b> ${s.phone}</div>` : ''}`;
}

export function buyerBlock(d: Doc, heading = 'BILL TO') {
  const b = d.buyer;
  return `
    <div class="small b muted">${heading}</div>
    <div class="b" style="font-size:13px">${b.name}</div>
    ${b.address ? `<div>${b.address}</div>` : ''}
    ${b.phone ? `<div><b>Mobile:</b> ${b.phone}</div>` : ''}
    ${b.gstin ? `<div><b>GSTIN:</b> ${b.gstin}</div>` : ''}
    ${d.applyGst ? `<div><b>Place of Supply:</b> ${d.meta.placeOfSupply}</div>` : ''}`;
}

export function shipBlock(d: Doc) {
  const addr = d.buyer.shipping || d.buyer.address;
  if (!addr) return '';
  return `<div class="small b muted">SHIP TO</div><div class="b">${d.buyer.name}</div><div>${addr}</div>`;
}

/** "Invoice", "Quotation", "Challan"… for the number and date labels. */
export function docWord(d: Doc): string {
  if (d.isCreditNote) return 'Credit Note';
  if (d.title === 'QUOTATION') return 'Quotation';
  if (d.title === 'DELIVERY CHALLAN') return 'Challan';
  if (d.title === 'PROFORMA INVOICE') return 'Proforma';
  return 'Invoice';
}

export function metaItems(d: Doc): [string, string][] {
  const m = d.meta;
  return (
    [
      [`${docWord(d)} No.`, m.invoiceNo],
      [d.isCreditNote ? 'Date' : `${docWord(d)} Date`, m.date],
      ['Against Invoice', m.refNo],
      ['Due Date', m.dueDate],
      ['P.O. No.', m.poNo],
      ['Vehicle No.', m.vehicleNo],
    ] as [string, string][]
  ).filter(([, v]) => v);
}

export function totalsRows(d: Doc, opts: { strongColor?: string } = {}) {
  const t = d.totals;
  const rows: string[] = [];
  const row = (l: string, v: string, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="r nowrap">${v}</td></tr>`;
  rows.push(row('Taxable Amount', t.taxable));
  if (t.discountRaw > 0) rows.push(row('Discount', `- ${t.discount}`, 'muted'));
  d.taxLines.forEach((x) => rows.push(row(x.label, x.amount)));
  if (t.chargesRaw > 0) rows.push(row(t.chargesLabel, t.charges));
  if (t.roundOffRaw !== 0) rows.push(row('Round Off', t.roundOff));
  rows.push(
    `<tr class="grand"><td class="b">Total Amount</td><td class="r b nowrap" style="${
      opts.strongColor ? `color:${opts.strongColor}` : ''
    }">${t.total}</td></tr>`,
  );
  if (d.isCreditNote) {
    if (t.receivedRaw > 0) rows.push(row('Refund Paid', t.received));
  } else if (t.receivedRaw > 0 || t.creditedRaw > 0) {
    if (t.receivedRaw > 0) rows.push(row('Received Amount', t.received));
    if (t.creditedRaw > 0) rows.push(row('Credit Note', `- ${t.credited}`));
    rows.push(row('Balance Due', t.balance, 'b'));
  }
  return rows.join('');
}

export function bankBlock(d: Doc) {
  const k = d.bank;
  if (!k && !d.qr) return '';
  return `
    <table class="bankq"><tr>
      ${
        k
          ? `<td><div class="b" style="margin-bottom:3px">Bank Details</div>
        <table class="kv">
          <tr><td class="muted">Name</td><td>${k.name}</td></tr>
          ${k.accountNo ? `<tr><td class="muted">Account No.</td><td>${k.accountNo}</td></tr>` : ''}
          ${k.ifsc ? `<tr><td class="muted">IFSC</td><td>${k.ifsc}</td></tr>` : ''}
          ${k.bankName ? `<tr><td class="muted">Bank</td><td>${k.bankName}</td></tr>` : ''}
        </table></td>`
          : ''
      }
      ${
        d.qr
          ? `<td style="width:110px" class="c"><div class="qr">${d.qr}</div>
        <div class="small muted">Scan to pay (UPI)</div><div class="small">${d.upiId}</div></td>`
          : ''
      }
    </tr></table>`;
}

export function termsBlock(d: Doc) {
  return `
    ${d.notes ? `<div class="b">Notes</div><div style="margin-bottom:6px">${d.notes}</div>` : ''}
    ${
      d.terms.length
        ? `<div class="b">Terms &amp; Conditions</div><ol class="terms">${d.terms.map((x) => `<li>${x}</li>`).join('')}</ol>`
        : ''
    }`;
}

export function signBlock(d: Doc, boxed = false) {
  return `<div class="c sign-wrap" style="${boxed ? 'border:1px solid #d1d5db;border-radius:8px;padding:8px;' : ''}">
    <div style="height:58px;display:flex;align-items:flex-end;justify-content:center">
      ${d.seller.signature ? `<img class="sign" src="${d.seller.signature}"/>` : ''}
    </div>
    <div class="small b">Authorised Signatory</div>
    <div class="small">For ${d.seller.name}</div>
  </div>`;
}

export function hsnTable(d: Doc, border: string) {
  if (!d.applyGst) return '';
  const head = d.isIgst
    ? `<th>HSN/SAC</th><th class="r">Taxable Value</th><th class="r">IGST Rate</th><th class="r">IGST Amount</th><th class="r">Total Tax</th>`
    : `<th>HSN/SAC</th><th class="r">Taxable Value</th><th class="r">CGST Rate</th><th class="r">CGST Amt</th><th class="r">SGST Rate</th><th class="r">SGST Amt</th><th class="r">Total Tax</th>`;
  const rows = d.hsn
    .map((h) =>
      d.isIgst
        ? `<tr><td>${h.hsn}</td><td class="r">${h.taxable}</td><td class="r">${h.rate}</td><td class="r">${h.igst}</td><td class="r">${h.tax}</td></tr>`
        : `<tr><td>${h.hsn}</td><td class="r">${h.taxable}</td><td class="r">${h.rate}</td><td class="r">${h.cgst}</td><td class="r">${h.rate}</td><td class="r">${h.sgst}</td><td class="r">${h.tax}</td></tr>`,
    )
    .join('');
  return `<table class="hsn" style="margin-top:8px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
  <style>.hsn th,.hsn td{border:1px solid ${border};padding:4px 6px;font-size:10px}.hsn td{white-space:nowrap}.hsn th{background:${d.tint}}</style>`;
}

export type Columns = { widths: number[]; fontSize: number };

// Rough printed width of a text in em. A little generous on purpose: phones
// print with their own font, and some are clearly wider than Roboto.
function textEm(s: string, bold = false): number {
  let em = 0;
  for (const ch of s) em += /[.,:;'| ]/.test(ch) ? 0.36 : /[%MW@]/.test(ch) ? 1 : /[A-Z]/.test(ch) ? 0.76 : 0.7;
  return em * (bold ? 1.06 : 1);
}

/**
 * Column widths (in %) so that the longest number of every column fits on one
 * line; the item name (second column) gets the rest. For very long amounts the
 * text gets a bit smaller instead of breaking a number in two.
 */
export function fitColumns(
  cols: { head: string; cells: string[]; total?: string[] }[],
  { nameMin = 0.26, capitals = true } = {},
): Columns {
  const PAGE = 718; // printable width of A4 with 10 mm margins, in CSS px
  const CELL = 14; // padding + border
  let fontSize = 11;
  for (;;) {
    const px = cols.map((c, i) =>
      i === 1
        ? 0
        : CELL +
          Math.max(
            textEm(capitals ? c.head.toUpperCase() : c.head, true) * 9.5,
            ...c.cells.map((x) => textEm(x) * fontSize),
            ...(c.total ?? []).map((x) => textEm(x, true) * fontSize),
          ),
    );
    const used = px.reduce((a, b) => a + b, 0) / PAGE;
    if (used <= 1 - nameMin || fontSize <= 8) {
      const scale = Math.min(1, (1 - nameMin) / used);
      const widths = px.map((w) => (w / PAGE) * scale * 100);
      widths[1] = 100 - widths.reduce((a, b) => a + b, 0);
      return { widths: widths.map((w) => Math.round(w * 100) / 100), fontSize };
    }
    fontSize -= 0.5;
  }
}
