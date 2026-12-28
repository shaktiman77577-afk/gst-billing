// "+" menu: everything the user can make, in one place.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Href, router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useApp } from '../context/AppContext';
import { useBusiness } from '../hooks/useBusiness';
import { StringKey } from '../i18n/strings';
import { colors, radius, text } from '../theme';
import { Press, Sheet } from './motion';
import { Text } from './Text';

const DOCS: { label: StringKey; href: Href }[] = [
  { label: 'v3_purchaseBill', href: '/purchases/new' },
  { label: 'v3_quotation', href: { pathname: '/bill/new', params: { type: 'quotation' } } },
  { label: 'v3_challan', href: '/challans/new' },
  { label: 'v3_proforma', href: '/proforma/new' },
  { label: 'v3_salesReturn', href: '/returns/sales' },
  { label: 'v3_purchaseReturn', href: '/purchases/return' },
];

const MONEY: { label: StringKey; href: Href; bg: string; fg: string }[] = [
  { label: 'paymentIn', href: { pathname: '/payment/new', params: { direction: 'in' } }, bg: '#E4F4E9', fg: '#0E5B2B' },
  { label: 'paymentOut', href: { pathname: '/payment/new', params: { direction: 'out' } }, bg: '#FCE9E7', fg: '#8F1D13' },
  { label: 'v3_expense', href: '/expenses/new', bg: '#FEF3DC', fg: '#7A3E06' },
];

export function CreateSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useApp();
  const business = useBusiness();
  const go = (href: Href) => {
    onClose();
    router.push(href);
  };
  return (
    <Sheet visible={visible} onClose={onClose}>
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={styles.head}>
              <Text style={styles.title}>{t('v3_createTitle')}</Text>
              <Press onPress={onClose} accessibilityLabel={t('cancel')} style={styles.close}>
                <Ionicons name="close" size={22} color={colors.text} />
              </Press>
            </View>

            <Press onPress={() => go('/bill/new')} style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
              <View style={styles.flex}>
                <Text style={styles.mainTitle}>{t('v3_saleBill')}</Text>
                <Text style={styles.mainSub}>
                  {business?.gst_registered === 0 ? t('v3_saleBillHintNoGst') : t('v3_saleBillHint')}
                </Text>
              </View>
              <Ionicons name="arrow-forward" size={22} color={colors.white} />
            </Press>

            <Text style={styles.group}>{t('v3_money')}</Text>
            <View style={styles.row}>
              {MONEY.map((m) => (
                <Press
                  key={m.label}
                  onPress={() => go(m.href)}
                  style={({ pressed }) => [styles.money, { backgroundColor: m.bg }, pressed && styles.pressed]}
                >
                  <Text style={[styles.moneyText, { color: m.fg }]} numberOfLines={2}>
                    {t(m.label)}
                  </Text>
                </Press>
              ))}
            </View>

            <Text style={styles.group}>{t('v3_otherDocs')}</Text>
            <View style={styles.grid}>
              {DOCS.map((d) => (
                <Press
                  key={d.label}
                  onPress={() => go(d.href)}
                  style={({ pressed }) => [styles.doc, pressed && styles.pressed]}
                >
                  <Text style={styles.docText} numberOfLines={1}>
                    {t(d.label)}
                  </Text>
                </Press>
              ))}
            </View>
          </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  title: { flex: 1, fontSize: text.xl, lineHeight: 22, fontWeight: '700', color: colors.text },
  close: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  mainTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: colors.white },
  mainSub: { fontSize: text.sm, lineHeight: 20, color: '#D5DFF7' },
  group: { fontSize: text.sm, lineHeight: 20, fontWeight: '700', color: colors.muted, marginTop: 16, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 10 },
  money: {
    flex: 1,
    minHeight: 50,
    borderRadius: radius.md + 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  moneyText: { fontSize: text.md, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  doc: {
    flexGrow: 1,
    flexBasis: '47%',
    minHeight: 46,
    borderRadius: radius.md + 2,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  docText: { fontSize: text.md, fontWeight: '500', color: colors.text },
});
