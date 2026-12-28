import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppAlert } from '../../src/components/AppDialog';
import { Text } from '../../src/components/Text';
import { FormHeader } from '../../src/components/FormHeader';
import { Button, Card, IconName, Screen, Overline } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { useMembership } from '../../src/hooks/useMembership';
import { StringKey } from '../../src/i18n/strings';
import { buyPlan } from '../../src/lib/membership';
import { formatPaise } from '../../src/lib/money';
import { Plan, savePercent } from '../../src/lib/plans';
import { openSupport } from '../../src/lib/support';
import { colors, radius } from '../../src/theme';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Only what a paid plan really adds. Cloud backup, reports and exports are free for everyone.
const PRO_FEATURES: { key: StringKey; icon: IconName; yearlyOnly?: boolean }[] = [
  { key: 'mem_featUnlimited', icon: 'infinite-outline' },
  { key: 'mem_featThemes', icon: 'color-palette-outline' },
  { key: 'mem_featWhiteLabel', icon: 'ribbon-outline' },
  { key: 'mem_featRecycle', icon: 'trash-bin-outline', yearlyOnly: true },
];

export default function MembershipScreen() {
  const { t, userId, email } = useApp();
  const mem = useMembership();
  const { plans } = mem.config;
  const [picked, setPicked] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { refresh } = mem;
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // The longest plan is preselected: it costs the least per month.
  const plan = plans.find((p) => p.id === picked) ?? plans[plans.length - 1];
  const active = mem.status === 'pro' && !!mem.member?.expires_at;
  const months = (p: Plan) => t('v3_months').replace('{n}', String(p.months));
  const planName = (id: string) => {
    const p = plans.find((x) => x.id === id);
    return p ? months(p) : id;
  };
  const support = () => void openSupport(email).catch(() => AppAlert.alert(t('v3_support'), t('v3_supportFail')));

  const buy = async () => {
    if (!userId || buying) return;
    setBuying(true);
    try {
      const r = await buyPlan(plan, userId, email);
      if (r === 'paid') AppAlert.alert(t('mem_title'), t('mem_paySuccess'), undefined, { tone: 'success' });
      else if (r === 'cancelled') AppAlert.alert(t('mem_title'), t('mem_payCancelled'));
      else if (r === 'offline') AppAlert.alert(t('mem_title'), t('noInternet'));
      else if (r === 'confirming') {
        // Money is already paid: never offer "try again" here.
        AppAlert.alert(t('v3_payConfirmingTitle'), t('v3_payConfirming'));
      } else {
        AppAlert.alert(
          t('v2_payNotDoneTitle'),
          t('v2_payNotDone'),
          [
            { text: t('v2_close'), style: 'cancel' },
            { text: t('v2_tryAgain'), onPress: () => void buy() },
          ],
          { tone: 'error' },
        );
      }
    } finally {
      setBuying(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const bottomBar = userId ? (
    <View style={styles.bar}>
      <View style={styles.barPrice}>
        <Text style={styles.barAmount}>
          {formatPaise(plan.price_paise)}
          <Text style={styles.barPer}> / {months(plan)}</Text>
        </Text>
        <Text style={styles.barNote}>{t(active ? 'v3_extendNote' : 'v3_oneTime')}</Text>
      </View>
      <Button
        label={buying ? t('mem_processing') : t(active ? 'v3_extendPlan' : 'v3_buyPlan')}
        onPress={() => void buy()}
        loading={buying}
        disabled={buying}
      />
    </View>
  ) : null;

  return (
    <View style={styles.flex}>
      <StatusBar style="dark" />
      <FormHeader title={t('mem_title')} />
      <Screen edges={['bottom']} footer={bottomBar} contentStyle={bottomBar ? styles.withBar : undefined}>
        {!userId ? (
          <Card>
            <Text style={styles.text}>{t('mem_loginNeeded')}</Text>
            <Button icon="log-in-outline" label={t('mem_loginGo')} onPress={() => router.replace('/login')} />
          </Card>
        ) : (
          <>
            <Card style={styles.status}>
              <View style={[styles.icon, { backgroundColor: active ? colors.successSoft : colors.primarySoft }]}>
                <Ionicons
                  name={active ? 'star' : 'receipt-outline'}
                  size={24}
                  color={active ? colors.success : colors.primary}
                />
              </View>
              <View style={styles.flexOnly}>
                <Text style={styles.big}>{t(active ? 'mem_statusPro' : 'mem_statusFree')}</Text>
                <Text style={styles.muted}>
                  {active
                    ? t('mem_proUntil').replace('{date}', formatDate(mem.member!.expires_at!))
                    : t('mem_freeNote').replace('{limit}', String(mem.billsLimit))}
                </Text>
              </View>
            </Card>

            {mem.status === 'unknown' && !mem.loading ? <Text style={styles.offline}>{t('mem_offlineNote')}</Text> : null}

            {mem.status === 'free' ? (
              <Card>
                <Text style={styles.kvVal}>
                  {t('mem_billsUsed')
                    .replace('{used}', String(Math.min(mem.billsUsed, mem.billsLimit)))
                    .replace('{limit}', String(mem.billsLimit))}
                </Text>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${Math.min(100, (mem.billsUsed / Math.max(1, mem.billsLimit)) * 100)}%` },
                    ]}
                  />
                </View>
              </Card>
            ) : null}

            <Overline>{t('mem_includesPro')}</Overline>
            <Card style={styles.featCard}>
              {PRO_FEATURES.map((f, i) => (
                <View key={f.key}>
                  {i > 0 ? <View style={styles.sep} /> : null}
                  <View style={styles.featRow}>
                    <View style={styles.featIcon}>
                      <Ionicons name={f.icon} size={19} color={colors.primary} />
                    </View>
                    <View style={styles.flexOnly}>
                      <Text style={styles.featText}>{t(f.key)}</Text>
                      {f.yearlyOnly ? <Text style={styles.featNote}>{t('v2_yearlyOnly')}</Text> : null}
                    </View>
                  </View>
                </View>
              ))}
            </Card>

            <Overline>{t('mem_viewPlans')}</Overline>
            {plans.map((p) => {
              const selected = p.id === plan.id;
              const pct = savePercent(p, plans);
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setPicked(p.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  style={[styles.planCard, selected && styles.planCardSelected]}
                >
                  <View style={[styles.radio, selected && styles.radioOn]}>
                    {selected ? <View style={styles.radioDot} /> : null}
                  </View>
                  <View style={[styles.flexOnly, styles.planTitleRow]}>
                    <Text style={styles.planName}>{months(p)}</Text>
                    {pct > 0 ? (
                      <View style={styles.saveBadge}>
                        <Text style={styles.saveText}>{t('v3_savePct').replace('{p}', String(pct))}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.price}>{formatPaise(p.price_paise)}</Text>
                </Pressable>
              );
            })}

            <Card>
              <View style={styles.rowHead}>
                <Ionicons name="receipt-outline" size={19} color={colors.primary} />
                <Text style={styles.head}>{t('mem_history')}</Text>
              </View>
              {!mem.member?.payments.length ? (
                <Text style={styles.muted}>{t('mem_noHistory')}</Text>
              ) : (
                mem.member.payments.map((row, i) => (
                  <View key={row.order_id}>
                    {i > 0 ? <View style={styles.sep} /> : null}
                    <View style={styles.histRow}>
                      <View style={styles.flexOnly}>
                        <Text style={styles.rowText}>
                          {planName(row.plan_id)}, {t('v3_paidUntil').replace('{date}', formatDate(row.expires_at))}
                        </Text>
                        <Text style={styles.muted}>
                          {formatDate(row.paid_at)}
                          {row.payment_id ? `, ${row.payment_id}` : ''}
                        </Text>
                      </View>
                      <Text style={styles.rowText}>{formatPaise(row.amount_paise)}</Text>
                    </View>
                  </View>
                ))
              )}
              <View style={styles.gap}>
                <Button
                  variant="outline"
                  icon="refresh-outline"
                  label={t('mem_restore')}
                  onPress={() => void onRefresh()}
                  loading={refreshing}
                />
                <Button variant="text" icon="logo-whatsapp" label={t('v3_support')} onPress={support} />
              </View>
            </Card>
          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  flexOnly: { flex: 1 },
  withBar: { paddingBottom: 12 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 54, height: 54, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  muted: { fontSize: 13, color: colors.muted },
  big: { fontSize: 18, fontWeight: '700', color: colors.text },
  text: { fontSize: 14, color: colors.text, lineHeight: 20 },
  offline: { fontSize: 12, color: colors.faint, textAlign: 'center' },
  kvVal: { fontSize: 14, fontWeight: '600', color: colors.text },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden', marginTop: 10 },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
  // Elegant compact feature list (myBillBook-style)
  featCard: { paddingVertical: 6 },
  featRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  featIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featNote: { fontSize: 12, lineHeight: 17, color: colors.warning },
  featText: { fontSize: 14, color: colors.text, lineHeight: 21 },
  // Selectable plan cards
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: 14,
  },
  planCardSelected: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.primary },
  planTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  planName: { fontSize: 15, fontWeight: '700', color: colors.text },
  saveBadge: { backgroundColor: colors.successSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  saveText: { fontSize: 11, fontWeight: '700', color: colors.success },
  price: { fontSize: 17, fontWeight: '700', color: colors.primary, marginTop: 2 },
  // Bottom buy bar (myBillBook-style, anchored)
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: colors.card,
  },
  barPrice: { flex: 1 },
  barAmount: { fontSize: 18, fontWeight: '700', color: colors.text },
  barPer: { fontSize: 13, fontWeight: '400', color: colors.muted },
  barNote: { fontSize: 12, color: colors.muted, marginTop: 1 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  head: { fontSize: 14, fontWeight: '700', color: colors.text },
  rowText: { fontSize: 14, fontWeight: '600', color: colors.text },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sep: { height: 1, backgroundColor: colors.border, marginVertical: 2 },
  gap: { marginTop: 12 },
});
