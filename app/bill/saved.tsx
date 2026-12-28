// "Bill saved": the next thing after a save is nearly always sending or
// printing it, so those are the big buttons here.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openDocument } from '../../src/components/BillRow';
import { FadeIn, PopIn, Press } from '../../src/components/motion';
import { Text } from '../../src/components/Text';
import { Button } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { DocType, getInvoice, Invoice, InvoiceLine } from '../../src/db/invoices';
import { useBillActions } from '../../src/hooks/useBillActions';
import { useBusiness } from '../../src/hooks/useBusiness';
import { StringKey } from '../../src/i18n/strings';
import { haptic } from '../../src/lib/haptics';
import { formatPaise } from '../../src/lib/money';
import { qrDataUrl, upiLink } from '../../src/pdf/qr';
import { colors, radius, tabular, text } from '../../src/theme';

const TITLE: Record<DocType, StringKey> = {
  tax_invoice: 'v3_billSaved',
  bill_of_supply: 'v3_billSaved',
  quotation: 'v3_quoteSaved',
  delivery_challan: 'v3_challanSaved',
  proforma: 'v3_proformaSaved',
};

export default function BillSavedScreen() {
  const db = useSQLiteContext();
  const { t } = useApp();
  const insets = useSafeAreaInsets();
  const business = useBusiness();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<{ invoice: Invoice; lines: InvoiceLine[] } | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const { busy, run } = useBillActions(business, data);

  useEffect(() => haptic.success(), []);

  useFocusEffect(
    useCallback(() => {
      getInvoice(db, id).then(setData);
    }, [db, id]),
  );

  const inv = data?.invoice;
  const isBill = inv?.doc_type === 'tax_invoice' || inv?.doc_type === 'bill_of_supply';
  const due = inv && isBill ? inv.total_paise - inv.received_paise - inv.credited_paise : 0;
  const upiId = business?.upi_id?.trim() ?? '';
  const qr = useMemo(
    () => (qrOpen && inv && business && upiId && due > 0 ? qrDataUrl(upiLink(upiId, business.name, due, inv.invoice_no)) : ''),
    [qrOpen, inv, business, upiId, due],
  );

  if (!inv) return <View style={styles.page} />;

  const again = () => {
    if (inv.doc_type === 'delivery_challan') router.replace('/challans/new');
    else if (inv.doc_type === 'proforma') router.replace('/proforma/new');
    else if (inv.doc_type === 'quotation') router.replace({ pathname: '/bill/new', params: { type: 'quotation' } });
    else router.replace('/bill/new');
  };
  const goHome = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate('/home');
  };

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 32 }]}>
        <View style={styles.top}>
          <PopIn style={styles.tick}>
            <Ionicons name="checkmark" size={32} color={colors.white} />
          </PopIn>
          <Text style={styles.title}>{t(TITLE[inv.doc_type])}</Text>
        </View>

        <FadeIn delay={90} style={styles.rest}>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.party} numberOfLines={2}>
                {inv.party_name}
              </Text>
              <Text style={styles.sub}>{inv.invoice_no}</Text>
            </View>
            <View style={styles.right}>
              <Text style={styles.amount}>{formatPaise(inv.total_paise)}</Text>
              {isBill ? (
                <Text style={[styles.status, { color: due > 0 ? colors.danger : colors.success }]}>
                  {due <= 0
                    ? t('paid')
                    : inv.received_paise > 0
                      ? t('v3_dueAmount').replace('{amount}', formatPaise(due))
                      : t('v3_notPaid')}
                </Text>
              ) : null}
            </View>
          </View>
          {qr ? (
            <View style={styles.qrWrap}>
              <Image source={{ uri: qr }} style={styles.qr} />
              <Text style={styles.sub}>{upiId}</Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <View style={styles.flex}>
              <Button variant="outline" label={isBill ? t('v3_seeBill') : t('v3_open')} onPress={() => openDocument(inv)} />
            </View>
            {isBill && due > 0 ? (
              <View style={styles.flex}>
                {upiId ? (
                  <Button variant="outline" label={qrOpen ? t('v3_hideQr') : t('v3_showQr')} onPress={() => setQrOpen((o) => !o)} />
                ) : (
                  <Button variant="outline" label={t('v3_addUpi')} onPress={() => router.push({ pathname: '/business-setup', params: { edit: '1' } })} />
                )}
              </View>
            ) : null}
          </View>
        </View>

        <Press
          onPress={() => run('whatsapp')}
          disabled={!!busy || !business}
          style={({ pressed }) => [styles.wa, (pressed || busy === 'whatsapp') && styles.pressed]}
        >
          {busy === 'whatsapp' ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <>
              <Ionicons name="logo-whatsapp" size={22} color={colors.white} />
              <Text style={styles.waText}>{t('v3_sendWhatsapp')}</Text>
            </>
          )}
        </Press>
        <View style={styles.row}>
          <White label={t('print')} busy={busy === 'print'} disabled={!!busy || !business} onPress={() => run('print')} />
          <White label={t('v3_sharePdf')} busy={busy === 'share'} disabled={!!busy || !business} onPress={() => run('share')} />
        </View>
        </FadeIn>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.flex}>
          <Button variant="outline" label={t('tabHome')} onPress={goHome} />
        </View>
        <View style={{ flex: 1.6 }}>
          <Button label={isBill ? t('v3_another') : t('v3_anotherDoc')} onPress={again} />
        </View>
      </View>
    </View>
  );
}

function White({ label, busy, disabled, onPress }: { label: string; busy: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.white, (pressed || busy) && styles.pressed]}>
      {busy ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.whiteText}>{label}</Text>}
    </Press>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  content: { padding: 16, gap: 12 },
  rest: { gap: 12 },
  top: { alignItems: 'center', gap: 12, marginBottom: 12 },
  tick: { width: 54, height: 54, borderRadius: 27, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg + 2, padding: 18, gap: 14 },
  row: { flexDirection: 'row', gap: 10 },
  right: { alignItems: 'flex-end' },
  party: { fontSize: text.lg, lineHeight: 20, fontWeight: '700', color: colors.text },
  sub: { fontSize: text.sm, lineHeight: 20, color: colors.muted },
  amount: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: colors.text, ...tabular },
  status: { fontSize: text.sm, lineHeight: 20, fontWeight: '500', ...tabular },
  qrWrap: { alignItems: 'center', gap: 8 },
  qr: { width: 220, height: 220 },
  wa: {
    minHeight: 48,
    borderRadius: radius.lg,
    backgroundColor: '#0F7A3D',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  waText: { fontSize: 15, fontWeight: '700', color: colors.white },
  white: { flex: 1, minHeight: 46, borderRadius: radius.lg, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  whiteText: { fontSize: 14, fontWeight: '700', color: colors.text },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
