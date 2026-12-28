// Five Pro designs for A4. Each has its own page layout, not just its own
// colours, and each fills the sheet even when the bill has only one item.
//   Letterhead  the classic Indian bill book: big centred name, ruled columns
//   Executive   coloured side panel with every contact and bank detail
//   Corporate   slanted colour block in the header, matching footer band
//   Modern      the amount to pay (with its UPI QR) comes first
//   GST Detail  taxable value and CGST / SGST / IGST shown for every item
import { bankBlock, Columns, fitColumns, metaItems, page, signBlock, termsBlock, totalsRows } from './blocks';
import { Doc } from './data';

const INK = '#111827';

// "TAX INVOICE" → "Tax invoice"
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const kv = (label: string, value: string) => (value ? `<div><span class="lb">${label}</span> ${value}</div>` : '');
// Ship-to is only worth its space when it is another address.
const otherShipping = (d: Doc) => (d.buyer.shipping && d.buyer.shipping !== d.buyer.address ? d.buyer.shipping : '');
const withoutQr = (d: Doc): Doc => ({ ...d, qr: '' });
const discount = (l: Doc['lines'][number]) => (l.discount ? `Discount ${l.discountPct || `₹${l.discount}`}` : '');
const colgroup = (c: Columns) => `<colgroup>${c.widths.map((w) => `<col style="width:${w}%"/>`).join('')}</colgroup>`;

const PREMIUM_CSS = `
  body { color: ${INK}; line-height: 1.45; } .page { padding: 0 1px; }
  .lb { color: #6b7280; }
  .num td, .num th { white-space: nowrap; }
  .num td.wrap, .num th.wrap { white-space: normal; overflow-wrap: anywhere; }
  .items th.r { text-align: right !important; }
  .bankq { width: auto; } .bankq > tbody > tr > td + td { padding-left: 26px; }
  .kv td { padding: 1px 10px 1px 0; } .kv td:first-child { white-space: nowrap; } .terms { margin: 2px 0 0 15px; padding: 0; }
  .sum td { padding: 4px 0; }
  .items thead { display: table-header-group; } .keep { break-inside: avoid; }
`;

// ---------- Letterhead ----------
export function letterhead(d: Doc): string {
  const c = d.color;
  const g = d.applyGst;
  const s = d.seller;
  const line = `1px solid ${c}`;
  const css = `${PREMIUM_CSS}
    .bar td { font-weight: 700; font-size: 10.5px; }
    .kind { display: inline-block; border: ${line}; color: ${c}; border-radius: 3px; padding: 2px 14px; font-size: 11.5px; }
    .shop { font-family: 'Noto Serif', Georgia, serif; font-weight: 700; font-size: 32px; line-height: 1.15; color: ${c}; text-align: center; margin-top: 8px; }
    .rule { border-top: 3px solid ${c}; border-bottom: ${line}; height: 6px; margin-top: 10px; }
    .who { border: ${line}; border-top: 0; }
    .who td { padding: 9px 12px; } .who > tbody > tr > td + td { border-left: ${line}; }
    .who .kv td { padding: 2px 10px 2px 0; border: 0; }
    .book { border-left: ${line}; border-right: ${line}; }
    .book td, .book th { padding: 6px 7px; border-left: ${line}; }
    .book td:first-child, .book th:first-child { border-left: 0; }
    .book th { background: ${c}; color: #fff; font-size: 10.5px; border-left-color: rgba(255,255,255,.35); }
    .book tr.last td { border-top: ${line}; border-bottom: ${line}; background: ${d.tint}; font-weight: 700; }
    .foot { border: ${line}; border-top: 0; } .foot > tbody > tr > td { padding: 9px 12px; }
    .foot > tbody > tr > td + td { border-left: ${line}; }
    .sum .grand td { border-top: ${line}; font-size: 15px; padding-top: 6px; color: ${c}; }
  `;
  const cols = fitColumns([
    { head: 'No.', cells: d.lines.map((l) => String(l.sno)) },
    { head: 'Particulars', cells: [] },
    ...(g ? [{ head: 'HSN', cells: d.lines.map((l) => l.hsn) }] : []),
    { head: 'Quantity', cells: d.lines.map((l) => l.qty), total: [d.totalQty] },
    { head: 'Rate', cells: d.lines.map((l) => l.rate) },
    ...(g ? [{ head: 'GST', cells: d.lines.map((l) => l.gstRate) }] : []),
    { head: 'Amount (₹)', cells: d.lines.map((l) => l.amount), total: [d.totals.total] },
  ], { capitals: false });
  const n = cols.widths.length;
  const rows = d.lines
    .map(
      (l) => `<tr><td class="c">${l.sno}</td><td class="wrap"><b>${l.name}</b>${
        l.discount ? `<div class="small lb">${discount(l)}</div>` : ''
      }</td>${g ? `<td class="c">${l.hsn}</td>` : ''}<td class="r">${l.qty}</td><td class="r">${l.rate}</td>${
        g ? `<td class="r">${l.gstRate}</td>` : ''
      }<td class="r"><b>${l.amount}</b></td></tr>`,
    )
    .join('');
  const body = `
  <table class="bar"><tr>
    <td style="width:34%">${s.gstin ? `GSTIN ${s.gstin}` : s.pan ? `PAN ${s.pan}` : ''}</td>
    <td class="c"><span class="kind">${sentence(d.title)}</span></td>
    <td class="r" style="width:34%">${s.phone ? `Mobile ${s.phone}` : ''}</td>
  </tr></table>
  ${s.logo ? `<div class="c" style="margin-top:8px"><img class="logo" style="max-height:52px" src="${s.logo}"/></div>` : ''}
  <div class="shop">${s.name}</div>
  ${s.tagline ? `<div class="c" style="font-size:12px;margin-top:2px">${s.tagline}</div>` : ''}
  ${s.address ? `<div class="c lb">${s.address}</div>` : ''}
  <div class="rule"></div>
  <table class="who"><tr>
    <td style="width:58%"><span class="lb">M/s</span> <b style="font-size:15px">${d.buyer.name}</b>
      ${d.buyer.address ? `<div>${d.buyer.address}</div>` : ''}
      ${kv('Mobile', d.buyer.phone)}${kv('GSTIN', d.buyer.gstin)}
      ${g ? kv('Place of supply', d.meta.placeOfSupply) : ''}
      ${otherShipping(d) ? kv('Deliver to', otherShipping(d)) : ''}</td>
    <td><table class="kv">${metaItems(d)
      .map(([k, v]) => `<tr><td class="lb nowrap">${k}</td><td><b>${v}</b></td></tr>`)
      .join('')}</table><div class="small lb" style="margin-top:3px">${sentence(d.copyLabel)}</div></td>
  </tr></table>
  <div class="grow" style="font-size:${cols.fontSize}px">
    <table class="book num items">${colgroup(cols)}<thead><tr><th>No.</th><th style="text-align:left">Particulars</th>${
      g ? '<th>HSN</th>' : ''
    }<th class="r">Quantity</th><th class="r">Rate</th>${g ? '<th class="r">GST</th>' : ''}<th class="r">Amount (₹)</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="book fillt">${colgroup(cols)}<tbody><tr>${'<td></td>'.repeat(n)}</tr></tbody></table>
    <table class="book num">${colgroup(cols)}<tbody><tr class="last"><td></td><td class="wrap r">Total</td>${
      g ? '<td></td>' : ''
    }<td class="r">${d.totalQty}</td><td></td>${g ? '<td></td>' : ''}<td class="r">${d.totals.total}</td></tr></tbody></table>
  </div>
  <table class="foot keep"><tr>
    <td style="width:58%"><span class="lb">In words</span><div style="margin-bottom:10px"><b>${d.totals.words}</b></div>${bankBlock(d)}</td>
    <td><table class="sum">${totalsRows(d)}</table></td></tr></table>
  <table class="foot keep"><tr><td style="width:58%">${termsBlock(d)}</td><td>${signBlock(d)}</td></tr></table>`;
  return page(d.meta.invoiceNo, css, body, d);
}

// ---------- Executive ----------
export function executive(d: Doc): string {
  const c = d.color;
  const g = d.applyGst;
  const s = d.seller;
  const css = `${PREMIUM_CSS}
    .frame { flex: 1; } .frame > tbody > tr { break-inside: auto; }
    .long .main > div { display: block; min-height: 0; }
    .side { width: 31%; background: ${c}; color: #fff; border-radius: 6px; padding: 22px 18px; }
    .side .lb { color: rgba(255,255,255,.74); }
    .side .shop { font-size: 21px; line-height: 1.2; font-weight: 700; }
    .side .sec { border-top: 1px solid rgba(255,255,255,.3); margin-top: 16px; padding-top: 14px; }
    .side .hd { font-size: 12.5px; font-weight: 700; margin-bottom: 4px; }
    .side .logo { background: #fff; border-radius: 6px; padding: 6px; max-width: 96px; margin-bottom: 12px; }
    .side .qrbox { background: #fff; border-radius: 6px; padding: 8px; width: 108px; margin-top: 10px; }
    .main { padding: 6px 0 0 24px; } .main > div { display: flex; flex-direction: column; min-height: 268mm; }
    .kind { font-size: 28px; font-weight: 300; line-height: 1.1; color: ${c}; }
    .facts { margin-top: 14px; border-top: 1px solid #d1d5db; border-bottom: 1px solid #d1d5db; }
    .facts td { padding: 9px 12px 9px 0; }
    .items { margin-top: 20px; }
    .items th { text-align: left; font-size: 10.5px; color: ${c}; padding: 0 6px 7px; border-bottom: 2px solid ${c}; }
    .items td { padding: 11px 6px; border-bottom: 1px solid #e5e7eb; }
    .items th:first-child, .items td:first-child { padding-left: 0; } .items th:last-child, .items td:last-child { padding-right: 0; }
    .sum .grand td { font-size: 17px; color: ${c}; border-top: 2px solid ${c}; padding-top: 9px; }
  `;
  const k = d.bank;
  const body = `
  <table class="frame"><tr>
    <td class="side">
      ${s.logo ? `<img class="logo" src="${s.logo}"/>` : ''}
      <div class="shop">${s.name}</div>
      ${s.tagline ? `<div class="lb">${s.tagline}</div>` : ''}
      <div style="margin-top:12px">${s.address}</div>
      <div style="margin-top:6px">${kv('Mobile', s.phone)}${kv('GSTIN', s.gstin)}${kv('PAN', s.pan)}</div>
      <div class="sec"><div class="hd">Billed to</div><b style="font-size:14px">${d.buyer.name}</b>
        ${d.buyer.address ? `<div>${d.buyer.address}</div>` : ''}${kv('Mobile', d.buyer.phone)}${kv('GSTIN', d.buyer.gstin)}
        ${g ? kv('Place of supply', d.meta.placeOfSupply) : ''}</div>
      ${otherShipping(d) ? `<div class="sec"><div class="hd">Deliver to</div>${otherShipping(d)}</div>` : ''}
      ${
        k || d.qr
          ? `<div class="sec keep"><div class="hd">How to pay</div>${
              k ? `${kv('Name', k.name)}${kv('Account', k.accountNo)}${kv('IFSC', k.ifsc)}${kv('Bank', k.bankName)}` : ''
            }${d.qr ? `<div class="qrbox qr">${d.qr}</div><div style="margin-top:4px">Scan with any UPI app</div>` : ''}</div>`
          : ''
      }
    </td>
    <td class="main"><div>
      <table><tr><td class="kind">${sentence(d.title)}</td><td class="r small lb" style="vertical-align:bottom">${sentence(d.copyLabel)}</td></tr></table>
      <table class="facts"><tr>${metaItems(d)
        .map(([l, v]) => `<td><div class="lb small">${l}</div><b>${v}</b></td>`)
        .join('')}</tr></table>
      <table class="items num"><thead><tr><th class="wrap">Item</th><th class="r">Quantity</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>
      ${d.lines
        .map(
          (l) => `<tr><td class="wrap"><b style="font-size:12px">${l.name}</b><div class="small lb">${[
            g && l.hsn ? `HSN ${l.hsn}` : '',
            g ? `GST ${l.gstRate}` : '',
            discount(l),
          ]
            .filter(Boolean)
            .join(', ')}</div></td><td class="r">${l.qty}</td><td class="r">${l.rate}</td><td class="r"><b>${l.amount}</b></td></tr>`,
        )
        .join('')}</tbody></table>
      <table class="keep" style="margin-top:14px"><tr><td style="width:40%"></td><td><table class="sum">${totalsRows(d)}</table></td></tr></table>
      <div class="keep" style="margin-top:12px"><span class="lb">In words</span><br/><b>${d.totals.words}</b></div>
      <div class="grow"></div>
      <table class="keep" style="margin-top:24px"><tr><td style="padding-right:18px">${termsBlock(d)}</td><td style="width:150px">${signBlock(d)}</td></tr></table>
    </div></td>
  </tr></table>`;
  return page(d.meta.invoiceNo, css, body, d);
}

// ---------- Corporate ----------
export function corporate(d: Doc): string {
  const c = d.color;
  const g = d.applyGst;
  const s = d.seller;
  const css = `${PREMIUM_CSS}
    .top { position: relative; height: 128px; }
    .top .strip, .top .block { position: absolute; top: 0; bottom: 0; right: 0; }
    .top .strip { width: 53%; background: ${d.tint}; clip-path: polygon(15% 0, 100% 0, 100% 100%, 0 100%); }
    .top .block { width: 49%; background: ${c}; color: #fff; clip-path: polygon(16.2% 0, 100% 0, 100% 100%, 0 100%); padding: 18px 20px 0 78px; text-align: right; }
    .top .kind { font-size: 25px; font-weight: 700; line-height: 1.15; }
    .top .me { position: absolute; left: 0; top: 6px; width: 47%; }
    .shop { font-size: 22px; font-weight: 700; line-height: 1.2; color: ${c}; }
    .who td { padding-right: 20px; } .hd { color: ${c}; font-weight: 700; margin-bottom: 3px; }
    .items { margin-top: 18px; }
    .items th { background: ${c}; color: #fff; font-size: 10.5px; padding: 8px 8px; text-align: left; }
    .items td { padding: 9px 8px; } .items tbody tr:nth-child(even) td { background: ${d.tint}; }
    .items tbody tr:last-child td { border-bottom: 2px solid ${c}; }
    .sum td { padding: 4px 8px; } .sum .grand td { background: ${c}; color: #fff; font-size: 15px; padding: 9px 8px; }
    .band { background: ${c}; color: #fff; padding: 9px 16px; margin-top: 14px; clip-path: polygon(0 0, 100% 0, 98% 100%, 0 100%); }
  `;
  const meta = metaItems(d);
  const body = `
  <div class="top"><div class="strip"></div>
    <div class="block"><div class="kind">${sentence(d.title)}</div>
      ${meta
        .slice(0, 3)
        .map(([l, v]) => `<div>${l} <b>${v}</b></div>`)
        .join('')}<div class="small" style="opacity:.8">${sentence(d.copyLabel)}</div></div>
    <div class="me"><table><tr>${s.logo ? `<td style="width:70px"><img class="logo" style="max-width:60px;max-height:60px" src="${s.logo}"/></td>` : ''}
      <td><div class="shop">${s.name}</div>${s.tagline ? `<div class="lb">${s.tagline}</div>` : ''}
      <div>${s.address}</div>${kv('GSTIN', s.gstin)}${kv('PAN', s.pan)}</td></tr></table></div>
  </div>
  <table class="who" style="margin-top:20px"><tr>
    <td style="width:44%"><div class="hd">Bill to</div><b style="font-size:14px">${d.buyer.name}</b>
      ${d.buyer.address ? `<div>${d.buyer.address}</div>` : ''}${kv('Mobile', d.buyer.phone)}${kv('GSTIN', d.buyer.gstin)}</td>
    ${otherShipping(d) ? `<td><div class="hd">Ship to</div>${otherShipping(d)}</td>` : ''}
    <td style="padding-right:0">${
      g ? `<div class="hd">Supply</div>${d.meta.placeOfSupply}<div class="lb">${d.isIgst ? 'IGST' : 'CGST and SGST'}</div>` : ''
    }${meta
      .slice(3)
      .map(([l, v]) => kv(l, v))
      .join('')}</td>
  </tr></table>
  <table class="items num"><thead><tr><th style="width:30px">No.</th><th class="wrap">Item</th>${g ? '<th>HSN</th>' : ''}<th class="r">Quantity</th><th class="r">Rate</th>${
    g ? '<th class="r">GST</th>' : ''
  }<th class="r">Amount</th></tr></thead><tbody>
  ${d.lines
    .map(
      (l) => `<tr><td>${l.sno}</td><td class="wrap"><b>${l.name}</b>${l.discount ? `<div class="small lb">${discount(l)}</div>` : ''}</td>${
        g ? `<td>${l.hsn}</td>` : ''
      }<td class="r">${l.qty}</td><td class="r">${l.rate}</td>${g ? `<td class="r">${l.gstRate}</td>` : ''}<td class="r"><b>${l.amount}</b></td></tr>`,
    )
    .join('')}</tbody></table>
  <table class="keep" style="margin-top:12px"><tr>
    <td style="width:54%;padding-right:24px"><div class="hd">In words</div>${d.totals.words}</td>
    <td><table class="sum">${totalsRows(d)}</table></td></tr></table>
  <div class="grow"></div>
  <table class="keep" style="margin-top:20px"><tr>
    <td style="padding-right:24px">${bankBlock(d)}<div style="margin-top:12px">${termsBlock(d)}</div></td>
    <td style="width:180px;vertical-align:bottom">${signBlock(d)}</td></tr></table>
  <div class="band"><b>${s.name}</b>${s.phone ? `, mobile ${s.phone}` : ''}</div>`;
  return page(d.meta.invoiceNo, css, body, d);
}

// ---------- Modern ----------
export function modern(d: Doc): string {
  const c = d.color;
  const g = d.applyGst;
  const s = d.seller;
  const t = d.totals;
  const isBill = /INVOICE|BILL/.test(d.title) && !d.title.startsWith('PROFORMA');
  const paid = isBill && t.balanceRaw <= 0;
  const [label, amount] = d.isCreditNote
    ? ['Credit to customer', t.total]
    : !isBill
      ? ['Total amount', t.total]
      : paid
        ? ['Paid in full', t.total]
        : ['Amount to pay', t.balance];
  // The big figure is what is left to pay; if that is not the bill total, say the total too.
  const partPaid = isBill && !paid && t.receivedRaw + t.creditedRaw > 0;
  const css = `${PREMIUM_CSS}
    .shop { font-size: 19px; font-weight: 700; line-height: 1.2; }
    .pay { background: ${d.tint}; border-left: 6px solid ${c}; margin-top: 18px; } .pay > tbody > tr > td { padding: 18px 20px; vertical-align: middle; }
    .pay .amt { font-size: 40px; line-height: 1.15; font-weight: 700; color: ${c}; letter-spacing: -.5px; }
    .pay .qr { background: #fff; padding: 7px; width: 110px; margin-left: auto; } .pay .qr svg { width: 96px; height: 96px; display: block; }
    .who { margin-top: 20px; } .who td { padding-right: 22px; } .hd { font-weight: 700; font-size: 12px; margin-bottom: 3px; }
    .items { margin-top: 22px; }
    .items th { text-align: left; color: #6b7280; font-weight: 500; font-size: 10.5px; padding: 0 8px 6px 0; border-bottom: 1.5px solid ${INK}; }
    .items td { padding: 11px 8px 11px 0; border-bottom: 1px solid #e5e7eb; font-size: 11.5px; }
    .items th:last-child, .items td:last-child { padding-right: 0; }
    .sum .grand td { border-top: 1.5px solid ${INK}; font-size: 14.5px; padding-top: 8px; }
    .end { border-top: 1px solid #d1d5db; margin-top: 18px; } .end > tbody > tr > td { padding: 14px 22px 0 0; }
  `;
  const body = `
  <table><tr>${s.logo ? `<td style="width:66px"><img class="logo" style="max-width:56px;max-height:56px" src="${s.logo}"/></td>` : ''}
    <td><div class="shop">${s.name}</div><div class="lb">${s.address}</div>
      <div>${[s.gstin ? `GSTIN ${s.gstin}` : '', s.phone ? `Mobile ${s.phone}` : ''].filter(Boolean).join(', ')}</div></td>
    <td class="r" style="width:190px"><div style="font-size:15px;font-weight:700">${sentence(d.title)}</div>
      <div>${d.meta.invoiceNo}</div><div class="lb">${d.meta.date}</div><div class="small lb">${sentence(d.copyLabel)}</div></td>
  </tr></table>
  <table class="pay keep"><tr><td><div style="font-size:13px">${label}</div><div class="amt nowrap">${amount}</div>
      <div>${partPaid ? `Bill total ${t.total}` : t.words}${
        !paid && d.meta.dueDate ? `<br/>Pay by <b>${d.meta.dueDate}</b>` : ''
      }</div></td>
    ${d.qr ? `<td class="r" style="width:240px"><div class="qr">${d.qr}</div><div class="small" style="margin-top:5px">Scan with any UPI app<br/>${d.upiId}</div></td>` : ''}
  </tr></table>
  <table class="who"><tr>
    <td style="width:46%"><div class="hd">For</div><b style="font-size:14px">${d.buyer.name}</b>
      ${d.buyer.address ? `<div>${d.buyer.address}</div>` : ''}${kv('Mobile', d.buyer.phone)}${kv('GSTIN', d.buyer.gstin)}</td>
    ${otherShipping(d) ? `<td><div class="hd">Deliver to</div>${otherShipping(d)}</td>` : ''}
    <td style="padding-right:0">${g ? `<div class="hd">Place of supply</div>${d.meta.placeOfSupply}` : ''}
      ${kv('Against invoice', d.meta.refNo)}${kv('P.O. No.', d.meta.poNo)}${kv('Vehicle', d.meta.vehicleNo)}</td>
  </tr></table>
  <table class="items num"><thead><tr><th class="wrap">Item</th>${g ? '<th>HSN</th>' : ''}<th class="r">Quantity</th><th class="r">Rate</th>${
    g ? '<th class="r">GST</th>' : ''
  }<th class="r">Amount</th></tr></thead><tbody>
  ${d.lines
    .map(
      (l) => `<tr><td class="wrap"><b>${l.name}</b>${l.discount ? `<div class="small lb">${discount(l)}</div>` : ''}</td>${
        g ? `<td class="lb">${l.hsn}</td>` : ''
      }<td class="r">${l.qty}</td><td class="r">${l.rate}</td>${g ? `<td class="r lb">${l.gstRate}</td>` : ''}<td class="r"><b>${l.amount}</b></td></tr>`,
    )
    .join('')}</tbody></table>
  <table class="keep" style="margin-top:10px"><tr><td style="width:52%"></td><td><table class="sum">${totalsRows(d)}</table></td></tr></table>
  <div class="grow"></div>
  <table class="end keep"><tr>${d.bank ? `<td style="width:34%">${bankBlock(withoutQr(d))}</td>` : ''}<td>${termsBlock(d)}</td><td style="width:160px;padding-right:0">${signBlock(d)}</td></tr></table>`;
  return page(d.meta.invoiceNo, css, body, d);
}

// ---------- GST Detail ----------
export function gstDetail(d: Doc): string {
  const c = d.color;
  const g = d.applyGst;
  const s = d.seller;
  const t = d.totals;
  const css = `${PREMIUM_CSS}
    .head { border-bottom: 2px solid ${c}; } .head td { padding-bottom: 12px; }
    .shop { font-size: 20px; font-weight: 700; line-height: 1.2; color: ${c}; }
    .kind { font-size: 17px; font-weight: 700; }
    .who td { padding: 11px 18px 0 0; } .hd { color: ${c}; font-weight: 700; margin-bottom: 2px; }
    .det { border-left: 1px solid #9ca3af; border-right: 1px solid #9ca3af; }
    .det th { background: ${c}; color: #fff; font-size: 9.5px; padding: 7px 6px; border-left: 1px solid rgba(255,255,255,.35); vertical-align: bottom; }
    .det td { padding: 7px 6px; border-left: 1px solid #d1d5db; } .det.items td { border-bottom: 1px solid #e5e7eb; }
    .det th:first-child, .det td:first-child { border-left: 0; }
    .det tr.last td { background: ${d.tint}; font-weight: 700; border-top: 1px solid #9ca3af; border-bottom: 1px solid #9ca3af; }
    .sum td { padding: 4px 0; } .sum .grand td { border-top: 2px solid ${c}; font-size: 15px; color: ${c}; padding-top: 7px; }
    .end { border-top: 1px solid #9ca3af; } .end > tbody > tr > td { padding: 12px 20px 0 0; }
  `;
  const taxCells = (l: Doc['lines'][number]) => (d.isIgst ? [l.tax] : [l.cgst, l.sgst]);
  const half = (r: string) => (d.isIgst ? r : `${Number((parseFloat(r) / 2).toFixed(3))}%`);
  const taxHeads = d.isIgst ? ['IGST'] : ['CGST', 'SGST'];
  const taxTotals = d.isIgst ? [d.itemTotals.igst] : [d.itemTotals.cgst, d.itemTotals.sgst];
  const showDisc = t.discountRaw > 0;
  const cols = fitColumns([
    { head: 'No.', cells: d.lines.map((l) => String(l.sno)) },
    { head: 'Item', cells: [] },
    { head: 'Quantity', cells: d.lines.map((l) => l.qty), total: [d.totalQty] },
    { head: 'Rate', cells: d.lines.map((l) => l.rate) },
    ...(showDisc ? [{ head: 'Discount', cells: d.lines.map((l) => l.discount), total: [t.discount] }] : []),
    ...(g
      ? [
          { head: 'Taxable', cells: d.lines.map((l) => l.taxable), total: [t.taxable] },
          ...taxHeads.map((head, i) => ({ head, cells: d.lines.map((l) => taxCells(l)[i]), total: [taxTotals[i]] })),
        ]
      : []),
    { head: 'Amount', cells: d.lines.map((l) => l.amount), total: [d.itemTotals.amount] },
  ], { capitals: false, nameMin: 0.22 });
  const sumOf = (cell: string) => `<td class="r">${cell}</td>`;
  const table = (cls: string, inner: string) => `<table class="det ${cls}">${colgroup(cols)}${inner}</table>`;
  const body = `
  <table class="head"><tr>${s.logo ? `<td style="width:74px"><img class="logo" style="max-width:62px;max-height:62px" src="${s.logo}"/></td>` : ''}
    <td><div class="shop">${s.name}</div>${s.tagline ? `<div class="lb">${s.tagline}</div>` : ''}<div>${s.address}</div>
      <div>${[s.gstin ? `<b>GSTIN ${s.gstin}</b>` : '', s.pan ? `PAN ${s.pan}` : '', s.phone ? `Mobile ${s.phone}` : ''].filter(Boolean).join(', ')}</div></td>
    <td class="r" style="width:190px"><div class="kind">${sentence(d.title)}</div><div class="small lb">${sentence(d.copyLabel)}</div></td></tr></table>
  <table class="who"><tr>
    <td style="width:42%"><div class="hd">Bill to</div><b style="font-size:13.5px">${d.buyer.name}</b>
      ${d.buyer.address ? `<div>${d.buyer.address}</div>` : ''}${kv('Mobile', d.buyer.phone)}${d.buyer.gstin ? `<div><b>GSTIN ${d.buyer.gstin}</b></div>` : ''}</td>
    <td>${otherShipping(d) ? `<div class="hd">Ship to</div>${otherShipping(d)}` : ''}${
      g ? `<div class="hd">Place of supply</div>${d.meta.placeOfSupply}` : ''
    }</td>
    <td style="padding-right:0;width:33%"><table class="kv">${metaItems(d)
      .map(([l, v]) => `<tr><td class="lb nowrap" style="padding:1px 10px 1px 0">${l}</td><td class="r" style="padding:1px 0"><b>${v}</b></td></tr>`)
      .join('')}</table></td>
  </tr></table>
  <div class="grow" style="margin-top:14px;font-size:${cols.fontSize}px">${table(
    'num items',
    `<thead><tr><th>No.</th><th class="wrap" style="text-align:left">Item</th><th class="r">Quantity</th><th class="r">Rate</th>${
    showDisc ? '<th class="r">Discount</th>' : ''
  }${g ? `<th class="r">Taxable</th>${taxHeads.map((h) => `<th class="r">${h}</th>`).join('')}` : ''}<th class="r">Amount</th></tr></thead><tbody>
  ${d.lines
    .map(
      (l) => `<tr><td class="c">${l.sno}</td><td class="wrap"><b>${l.name}</b>${g && l.hsn ? `<div class="small lb">HSN ${l.hsn}</div>` : ''}</td>
      <td class="r">${l.qty}</td><td class="r">${l.rate}${l.rateInclGst ? '<div class="small lb">incl. GST</div>' : ''}</td>${showDisc ? `<td class="r">${l.discount || '-'}</td>` : ''}${
        g
          ? `<td class="r">${l.taxable}</td>${taxCells(l)
              .map((x) => `<td class="r">${x}<div class="small lb">${half(l.gstRate)}</div></td>`)
              .join('')}`
          : ''
      }<td class="r"><b>${l.amount}</b></td></tr>`,
    )
    .join('')}</tbody>`,
  )}${table('fillt', `<tbody><tr>${'<td></td>'.repeat(cols.widths.length)}</tr></tbody>`)}${table(
    'num',
    `<tbody><tr class="last"><td></td><td class="wrap">Total</td><td class="r">${d.totalQty}</td><td></td>${showDisc ? sumOf(t.discount) : ''}${
    g ? `${sumOf(t.taxable)}${taxTotals.map(sumOf).join('')}` : ''
  }<td class="r">${d.itemTotals.amount}</td></tr></tbody>`,
  )}</div>
  <table class="keep" style="margin-top:14px"><tr>
    <td style="width:56%;padding-right:28px"><div class="hd">In words</div>${d.totals.words}</td>
    <td><table class="sum">${totalsRows(d)}</table></td></tr></table>
  <table class="end keep" style="margin-top:18px"><tr><td style="width:44%">${bankBlock(d)}</td><td>${termsBlock(d)}</td><td style="width:150px;padding-right:0">${signBlock(d)}</td></tr></table>`;
  return page(d.meta.invoiceNo, css, body, d);
}
