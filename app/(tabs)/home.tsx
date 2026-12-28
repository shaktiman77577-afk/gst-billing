import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BillRow } from '../../src/components/BillRow';
import { EmptyState } from '../../src/components/EmptyState';
import { GstDeadlinesCard } from '../../src/components/GstDeadlinesCard';
import { FadeIn, Money, Press } from '../../src/components/motion';
import { Text } from '../../src/components/Text';
import { useApp } from '../../src/context/AppContext';
import { InvoiceListRow, recentBills } from '../../src/db/invoices';
import { getMeta } from '../../src/db/meta';
import { partyTotals } from '../../src/db/parties';
import { useBusiness } from '../../src/hooks/useBusiness';
import { AlertCounts, getAlertCounts } from '../../src/lib/alerts';
import { monthStartIso, todayIso } from '../../src/lib/dates';
import { formatPaise } from '../../src/lib/money';
import { salesSummary } from '../../src/lib/reports';
import { hasUnsyncedChanges } from '../../src/sync/engine';
import { colors, radius, spacing, tabular, text } from '../../src/theme';

type Cloud = 'saved' | 'saving' | 'issue';

export default function HomeScreen() {
  const db = useSQLiteContext();
  const { t, businessId, language } = useApp();
  const insets = useSafeAreaInsets();
  const business = useBusiness();
  const [totals, setTotals] = useState({ toCollect: 0, toPay: 0 });
  const [recent, setRecent] = useState<InvoiceListRow[] | null>(null);
  const [month, setMonth] = useState({ totalPaise: 0, taxPaise: 0 });
  const [alerts, setAlerts] = useState<AlertCounts>({ lowStock: 0, overdueCount: 0, overdueTotal: 0 });
  const [cloud, setCloud] = useState<Cloud | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!businessId) return;
    const [bal, bills, sales, al] = await Promise.all([
      partyTotals(db, businessId),
      recentBills(db, businessId, 5),
      salesSummary(db, businessId, monthStartIso(), todayIso()),
      getAlertCounts(db, businessId, todayIso()),
    ]);
    setTotals(bal);
    setRecent(bills);
    setMonth(sales);
    setAlerts(al);
  }, [db, businessId]);

  // Quiet line under the shop name; looked at again while an upload is due.
  const checkCloud = useCallback(async () => {
    try {
      const pending = await hasUnsyncedChanges(db);
      const err = await getMeta(db, 'sync_last_error');
      setCloud(!pending ? 'saved' : err ? 'issue' : 'saving');
    } catch {
      setCloud(null);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void checkCloud();
      const timer = setInterval(() => void checkCloud(), 8000);
      return () => clearInterval(timer);
    }, [load, checkCloud]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([load(), checkCloud()]);
    } finally {
      setRefreshing(false);
    }
  };

  const initials =
    (business?.name ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || '₹';
  const monthName = new Date().toLocaleDateString('en-IN', { month: 'long' });

  return (
    <View style={styles.flex}>
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headText}>
          <Text style={styles.bizName} numberOfLines={1}>
            {business?.name ?? ''}
          </Text>
          {cloud ? (
            <Text
              style={[styles.cloud, cloud === 'issue' && { color: colors.warning }, cloud === 'saving' && { color: colors.muted }]}
              numberOfLines={1}
            >
              {t(cloud === 'saved' ? 'v3_savedCloud' : cloud === 'saving' ? 'v3_savingCloud' : 'v3_cloudIssue')}
            </Text>
          ) : null}
        </View>
        <Press
          onPress={() => router.push('/search')}
          accessibilityLabel={t('v3_searchAll')}
          style={({ pressed }) => [styles.headBtn, pressed && styles.pressed]}
        >
          <Ionicons name="search" size={21} color={colors.primary} />
        </Press>
        <Press
          onPress={() => router.navigate('/more')}
          accessibilityLabel={t('v3_menu')}
          style={({ pressed }) => [styles.headBtn, styles.avatar, pressed && styles.pressed]}
        >
          <Text style={styles.avatarText}>{initials}</Text>
        </Press>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
      >
        <View style={styles.money}>
          <Press style={styles.moneyRow} onPress={() => router.navigate('/parties')}>
            <View style={{ flex: 1.25 }}>
              <Text style={styles.moneyLabel}>{t('v3_willGet')}</Text>
              <Money paise={totals.toCollect} style={styles.moneyBig} numberOfLines={1} adjustsFontSizeToFit />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.moneyLabel}>{t('v3_willGive')}</Text>
              <Money paise={totals.toPay} style={styles.moneySmall} numberOfLines={1} adjustsFontSizeToFit />
            </View>
          </Press>
          <View style={styles.payRow}>
            <Press
              onPress={() => router.push({ pathname: '/payment/new', params: { direction: 'in' } })}
              style={({ pressed }) => [styles.payBtn, styles.payIn, pressed && styles.pressed]}
            >
              <Text style={[styles.payText, { color: colors.primary }]}>{t('paymentIn')}</Text>
            </Press>
            <Press
              onPress={() => router.push({ pathname: '/payment/new', params: { direction: 'out' } })}
              style={({ pressed }) => [styles.payBtn, styles.payOut, pressed && styles.pressed]}
            >
              <Text style={[styles.payText, { color: colors.white }]}>{t('paymentOut')}</Text>
            </Press>
          </View>
        </View>

        <Press style={({ pressed }) => [styles.stats, pressed && styles.pressed]} onPress={() => router.push('/reports')}>
          <View style={styles.flexOnly}>
            <Text style={styles.statLabel}>{t('v3_salesIn').replace('{month}', monthName)}</Text>
            <Money paise={month.totalPaise} style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit />
          </View>
          {business?.gst_registered ? (
            <View style={styles.flexOnly}>
              <Text style={styles.statLabel}>{t('v3_gstOnSales')}</Text>
              <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
                {formatPaise(month.taxPaise)}
              </Text>
            </View>
          ) : null}
        </Press>

        {alerts.overdueCount > 0 ? (
          <AlertLine
            text={(alerts.overdueCount === 1 ? t('v3_overdueLine1') : t('v3_overdueLine'))
              .replace('{n}', String(alerts.overdueCount))
              .replace('{total}', formatPaise(alerts.overdueTotal))}
            action={t('v3_remind')}
            onPress={() => router.push('/alerts/overdue')}
          />
        ) : null}
        {alerts.lowStock > 0 ? (
          <AlertLine
            text={(alerts.lowStock === 1 ? t('v3_lowLine1') : t('v3_lowLine')).replace('{n}', String(alerts.lowStock))}
            action={t('v3_see')}
            onPress={() => router.navigate({ pathname: '/items', params: { filter: 'low', at: String(Date.now()) } })}
          />
        ) : null}

        <FadeIn style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>{t('recentBills')}</Text>
            {recent?.length ? (
              <Press onPress={() => router.navigate('/bills')} hitSlop={12}>
                <Text style={styles.link}>{t('v3_seeAll')}</Text>
              </Press>
            ) : null}
          </View>
          {recent === null ? null : recent.length === 0 ? (
            <EmptyState icon="receipt-outline" title={t('noBillsYet')} hint={t('noBillsHint')} />
          ) : (
            recent.map((b) => (
              <View key={b.id} style={styles.rowSep}>
                <BillRow bill={b} flat />
              </View>
            ))
          )}
        </FadeIn>

        <GstDeadlinesCard key={language ?? 'en'} />
      </ScrollView>
    </View>
  );
}

function AlertLine({ text: label, action, onPress }: { text: string; action: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={({ pressed }) => [styles.alert, pressed && styles.pressed]}>
      <Text style={styles.alertText}>{label}</Text>
      <Text style={styles.alertAction}>{action}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  flexOnly: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  content: { padding: spacing.lg, gap: 10, paddingBottom: 28 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    paddingHorizontal: spacing.lg,
    paddingBottom: 10,
  },
  headText: { flex: 1, minWidth: 0 },
  bizName: { fontSize: text.xl, lineHeight: 22, fontWeight: '700', color: colors.text },
  cloud: { fontSize: text.xs, lineHeight: 16, fontWeight: '500', color: colors.success },
  headBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: { backgroundColor: colors.primary },
  avatarText: { fontSize: 15, fontWeight: '700', color: colors.white },

  money: { backgroundColor: colors.primary, borderRadius: radius.lg + 2, padding: 14, gap: 12 },
  moneyRow: { flexDirection: 'row', gap: 16 },
  moneyLabel: { fontSize: text.sm, lineHeight: 18, color: '#D5DFF7' },
  moneyBig: { fontSize: text.display, lineHeight: 30, fontWeight: '700', letterSpacing: -0.5, color: colors.white, ...tabular },
  moneySmall: { fontSize: 17, lineHeight: 30, fontWeight: '700', color: colors.white, ...tabular },
  payRow: { flexDirection: 'row', gap: 10 },
  payBtn: { flex: 1, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  payIn: { backgroundColor: colors.white },
  payOut: { borderWidth: 1, borderColor: '#7F97D3' },
  payText: { fontSize: text.md, fontWeight: '700' },

  stats: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 11 },
  statLabel: { fontSize: text.xs, lineHeight: 16, color: colors.muted },
  statValue: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.text, ...tabular },

  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FEF3DC',
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 42,
  },
  alertText: { flex: 1, fontSize: text.md, lineHeight: 19, fontWeight: '500', color: '#7A3E06' },
  alertAction: { fontSize: text.md, fontWeight: '700', color: '#7A3E06' },

  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 2 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 42 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  link: { fontSize: text.sm, fontWeight: '700', color: colors.primary },
  rowSep: { borderTopWidth: 1, borderTopColor: colors.divider },
});
