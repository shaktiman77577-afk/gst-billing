import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../src/components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { FormHeader } from '../../src/components/FormHeader';
import { Button } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { getInvoice, Invoice, InvoiceLine } from '../../src/db/invoices';
import { useBillActions } from '../../src/hooks/useBillActions';
import { useBusiness } from '../../src/hooks/useBusiness';
import { useMembership } from '../../src/hooks/useMembership';
import { forPreview, invoiceHtml } from '../../src/pdf/share';
import { colors, radius, text } from '../../src/theme';

export default function BillPreviewScreen() {
  const db = useSQLiteContext();
  const { t } = useApp();
  const business = useBusiness();
  const mem = useMembership();
  const isPro = mem.status === 'pro';
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<{ invoice: Invoice; lines: InvoiceLine[] } | null>(null);
  const { busy, run } = useBillActions(business, data);

  useEffect(() => {
    getInvoice(db, id).then(setData);
  }, [db, id]);

  const html = useMemo(
    () =>
      business && data
        ? invoiceHtml(business, data.invoice, data.lines, { isPro })
        : null,
    [business, data, isPro],
  );

  return (
    <View style={styles.flex}>
      <StatusBar style="dark" />
      <FormHeader title={data?.invoice.invoice_no ?? t('preview')} />
      <View style={styles.previewWrap}>
        {html ? (
          <WebView
            originWhitelist={['*']}
            source={{ html: forPreview(html) }}
            style={styles.web}
            scalesPageToFit
            setBuiltInZoomControls
            setDisplayZoomControls={false}
          />
        ) : null}
      </View>
      <SafeAreaView edges={['bottom']} style={styles.footer}>
        {data && !data.invoice.cancelled_at ? (
          <Pressable
            onPress={() => run('whatsapp')}
            disabled={busy === 'whatsapp'}
            style={({ pressed }) => [styles.wa, pressed && { opacity: 0.85 }, busy === 'whatsapp' && { opacity: 0.7 }]}
          >
            {busy === 'whatsapp' ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Ionicons name="logo-whatsapp" size={18} color="#1DA851" />
                <Text style={styles.waText}>{t('whatsapp')}</Text>
              </>
            )}
          </Pressable>
        ) : null}
        <View style={styles.bar}>
          <View style={styles.flexOnly}>
            <Button variant="outline" icon="print-outline" label={t('print')} onPress={() => run('print')} loading={busy === 'print'} />
          </View>
          <View style={styles.flexOnly}>
            <Button icon="share-social-outline" label={t('sharePdf')} onPress={() => run('share')} loading={busy === 'share'} />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  flexOnly: { flex: 1 },
  previewWrap: { flex: 1, margin: 12, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.white },
  web: { flex: 1, backgroundColor: colors.white },
  bar: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    paddingTop: 12,
  },
  footer: {
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  wa: {
    marginHorizontal: 16,
    marginTop: 12,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  waText: { color: colors.text, fontSize: text.md, fontWeight: '500' },
});
