import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { useApp } from '../context/AppContext';
import { InvoiceListRow, isReturnKind } from '../db/invoices';
import { formatDate, todayIso } from '../lib/dates';
import { formatPaise } from '../lib/money';
import { colors, radius, tabular, text } from '../theme';

/** The right screen for a document: challans and proformas have their own. */
export function openDocument(doc: { id: string; doc_type: string }) {
  if (doc.doc_type === 'delivery_challan') router.push(`/challans/${doc.id}`);
  else if (doc.doc_type === 'proforma') router.push(`/proforma/${doc.id}`);
  else router.push(`/bill/${doc.id}`);
}

export function BillRow({
  bill,
  flat = false,
}: {
  bill: InvoiceListRow & { due_date?: string | null };
  flat?: boolean;
}) {
  const { t } = useApp();
  const due = bill.total_paise - bill.received_paise - bill.credited_paise;
  const isReturn = isReturnKind(bill.kind);
  const cancelled = bill.status === 'cancelled';
  const overdue = !!bill.due_date && bill.due_date < todayIso();

  let status: string;
  let tone: string;
  if (cancelled) {
    status = t('cancelled');
    tone = colors.muted;
  } else if (isReturn) {
    status = bill.kind === 'sales_return' ? t('salesReturn') : t('creditNote');
    tone = colors.primary;
  } else if (bill.doc_type === 'quotation') {
    status = bill.ref_invoice_no ? `${t('q_convertedTo')} ${bill.ref_invoice_no}` : t('q_quotation');
    tone = bill.ref_invoice_no ? colors.success : colors.muted;
  } else if (due <= 0) {
    status = t('paid');
    tone = colors.success;
  } else {
    status = (overdue ? t('v3_overdueAmount') : t('v3_dueAmount')).replace('{amount}', formatPaise(due));
    tone = bill.status === 'partial' && !overdue ? colors.warning : colors.danger;
  }

  return (
    <Pressable
      onPress={() => openDocument(bill)}
      android_ripple={{ color: colors.primaryLight }}
      style={({ pressed }) => [styles.row, !flat && styles.card, pressed && Platform.OS !== 'android' && { opacity: 0.7 }]}
    >
      <View style={styles.flex}>
        <Text style={styles.party} numberOfLines={1}>
          {bill.party_name}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {bill.invoice_no}, {formatDate(bill.invoice_date).slice(0, 6)}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, cancelled && styles.strike]}>
          {isReturn ? '− ' : ''}
          {formatPaise(bill.total_paise)}
        </Text>
        <Text style={[styles.status, { color: tone }]} numberOfLines={1}>
          {status}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, minHeight: 52 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: 14 },
  flex: { flex: 1, minWidth: 0 },
  party: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.text },
  sub: { fontSize: text.xs, lineHeight: 16, color: colors.muted, ...tabular },
  right: { alignItems: 'flex-end', maxWidth: '55%' },
  amount: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.text, ...tabular },
  strike: { color: colors.faint, textDecorationLine: 'line-through' },
  status: { fontSize: text.xs, lineHeight: 16, fontWeight: '500', ...tabular },
});
