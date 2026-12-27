// Share, print and WhatsApp for one document. Used by the bill, its preview
// and the "bill saved" screen, so all three behave the same.
import { useState } from 'react';
import { AppAlert } from '../components/AppDialog';
import { useApp } from '../context/AppContext';
import { Business } from '../db/businesses';
import { Invoice, InvoiceLine, isReturnKind } from '../db/invoices';
import { formatDate } from '../lib/dates';
import { formatPaise } from '../lib/money';
import { CopyKind } from '../pdf/data';
import { billWhatsappText, invoiceHtml, printBill, sharePdf, sharePdfOnWhatsApp } from '../pdf/share';
import { useMembership } from './useMembership';

export type BillAction = 'share' | 'print' | 'whatsapp';

export function useBillActions(
  business: Business | null,
  data: { invoice: Invoice; lines: InvoiceLine[] } | null,
  copy?: CopyKind,
) {
  const { t } = useApp();
  const isPro = useMembership().status === 'pro';
  const [busy, setBusy] = useState<BillAction | null>(null);

  const run = async (kind: BillAction) => {
    if (!business || !data || busy) return;
    const { invoice: inv, lines } = data;
    setBusy(kind);
    try {
      const html = invoiceHtml(business, inv, lines, { isPro, copy });
      if (kind === 'share') await sharePdf(html, inv.invoice_no);
      else if (kind === 'print') await printBill(html);
      else {
        const balance = inv.total_paise - inv.received_paise - inv.credited_paise;
        const caption = billWhatsappText(t, {
          name: inv.party_name,
          no: inv.invoice_no,
          date: formatDate(inv.invoice_date),
          amount: formatPaise(inv.total_paise),
          balance:
            !isReturnKind(inv.kind) && inv.doc_type !== 'quotation' && balance > 0 ? formatPaise(balance) : undefined,
          business: business.name,
        });
        await sharePdfOnWhatsApp(html, inv.invoice_no, inv.party_phone, caption);
      }
    } catch (e) {
      // Closing the share or print window is not an error.
      if (!/cancel|did not complete/i.test(String((e as Error)?.message ?? e))) AppAlert.alert(t('appName'), t('pdfError'));
    } finally {
      setBusy(null);
    }
  };

  return { busy, run };
}
