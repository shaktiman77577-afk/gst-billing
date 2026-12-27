import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BillRow } from '../../src/components/BillRow';
import { DateRangePicker } from '../../src/components/DateRangePicker';
import { EmptyState } from '../../src/components/EmptyState';
import { Header } from '../../src/components/Header';
import { SearchBar } from '../../src/components/SearchBar';
import { Text } from '../../src/components/Text';
import { useApp } from '../../src/context/AppContext';
import { BillFilter, BillListItem, BillQuery, billTotals, searchBills } from '../../src/db/invoices';
import { StringKey } from '../../src/i18n/strings';
import { DateRange, DR_PRESET_LABELS } from '../../src/lib/dateRange';
import { todayIso } from '../../src/lib/dates';
import { formatPaise } from '../../src/lib/money';
import { colors, radius, spacing, tabular, text } from '../../src/theme';

const PAGE = 60;
type DocKind = 'sale' | 'quotation' | 'return' | 'cancelled';
const KINDS: { id: DocKind; label: StringKey }[] = [
  { id: 'sale', label: 'v3_typeSale' },
  { id: 'quotation', label: 'v3_typeQuotes' },
  { id: 'return', label: 'v3_typeReturns' },
  { id: 'cancelled', label: 'v3_typeCancelled' },
];
type Tab = 'all' | 'due' | 'overdue' | 'paid';
const TABS: { id: Tab; label: StringKey }[] = [
  { id: 'all', label: 'all' },
  { id: 'due', label: 'v3_filterDue' },
  { id: 'overdue', label: 'v3_filterOverdue' },
  { id: 'paid', label: 'paid' },
];

export default function BillsScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { t, businessId } = useApp();
  const params = useLocalSearchParams<{ kind?: string; at?: string }>();
  const [kind, setKind] = useState<DocKind>('sale');
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<DateRange | null>(null);
  const [rows, setRows] = useState<BillListItem[]>([]);
  const [totals, setTotals] = useState({ count: 0, total: 0, due: 0 });
  const [loaded, setLoaded] = useState(false);
  const [more, setMore] = useState(false);
  const [rangeSheet, setRangeSheet] = useState(false);
  const [kindSheet, setKindSheet] = useState(false);
  const run = useRef(0); // answers of an older filter are dropped
  const size = useRef(PAGE);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 200);
    return () => clearTimeout(timer);
  }, [query]);

  // "Quotations" in the menu opens this list on that type.
  useEffect(() => {
    if (params.kind === 'quotation') setKind('quotation');
  }, [params.kind, params.at]);

  const filter: BillFilter = kind === 'sale' ? tab : kind;
  const load = useCallback(
    async (limit: number) => {
      if (!businessId) return;
      const me = ++run.current;
      const q: BillQuery = { filter, search, from: range?.from, to: range?.to, today: todayIso() };
      const [list, sum] = await Promise.all([searchBills(db, businessId, q, limit), billTotals(db, businessId, q)]);
      if (me !== run.current) return;
      size.current = limit;
      setRows(list);
      setTotals(sum);
      setMore(list.length < sum.count);
      setLoaded(true);
    },
    [db, businessId, filter, search, range],
  );

  useFocusEffect(
    useCallback(() => {
      void load(PAGE);
    }, [load]),
  );

  const plain = !search && !range;

  return (
    <View style={styles.flex}>
      <StatusBar style="dark" />
      <Header title={kind === 'sale' ? t('tabBills') : t(KINDS.find((k) => k.id === kind)!.label)}>
        <SearchBar value={query} onChange={setQuery} placeholder={t('searchBills')} />
        <View style={styles.pickRow}>
          <PickButton label={t(KINDS.find((k) => k.id === kind)!.label)} onPress={() => setKindSheet(true)} />
          <PickButton
            icon="calendar-outline"
            label={range ? t(DR_PRESET_LABELS[range.preset]) : t('dr_filter')}
            onPress={() => setRangeSheet(true)}
            onClear={range ? () => setRange(null) : undefined}
          />
        </View>
        {kind === 'sale' ? (
          <View style={styles.tabs} accessibilityRole="tablist">
            {TABS.map((x) => {
              const on = x.id === tab;
              return (
                <Pressable
                  key={x.id}
                  onPress={() => setTab(x.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={[styles.tab, on && styles.tabOn]}
                >
                  <Text style={[styles.tabText, on && { color: colors.white }]} numberOfLines={1}>
                    {t(x.label)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Header>

      <FlatList
        data={rows}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (more) void load(size.current + PAGE);
        }}
        ListHeaderComponent={
          totals.count > 0 ? (
            <View style={styles.summary}>
              <Text style={styles.count}>
                {(kind === 'sale' ? t('v3_countBills') : t('v3_countDocs')).replace('{n}', String(totals.count))}
                {kind === 'sale' ? `, ${formatPaise(totals.total)}` : ''}
              </Text>
              {kind === 'sale' ? (
                <Text style={styles.due}>
                  {totals.due > 0 ? t('v3_dueTotal').replace('{amount}', formatPaise(totals.due)) : t('v3_nothingDue')}
                </Text>
              ) : null}
            </View>
          ) : null
        }
        renderItem={({ item, index }) => (
          <View style={[styles.row, index === 0 && styles.rowFirst, index === rows.length - 1 ? styles.rowLast : styles.rowSep]}>
            <BillRow bill={item} flat />
          </View>
        )}
        ListEmptyComponent={
          loaded ? (
            plain && tab === 'all' && kind === 'sale' ? (
              <EmptyState icon="receipt-outline" title={t('noBillsYet')} hint={t('noBillsHint')} />
            ) : (
              <EmptyState icon="search-outline" title={t('noBillsFound')} hint="" />
            )
          ) : null
        }
      />

      <DateRangePicker
        visible={rangeSheet}
        onClose={() => setRangeSheet(false)}
        value={range}
        onApply={(r) => {
          setRange(r);
          setRangeSheet(false);
        }}
      />
      <Modal visible={kindSheet} transparent animationType="fade" onRequestClose={() => setKindSheet(false)} statusBarTranslucent navigationBarTranslucent>
        <Pressable style={styles.backdrop} onPress={() => setKindSheet(false)}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
            {KINDS.map((k) => (
              <Pressable
                key={k.id}
                onPress={() => {
                  setKind(k.id);
                  setKindSheet(false);
                }}
                style={({ pressed }) => [styles.sheetRow, pressed && { opacity: 0.6 }]}
              >
                <Text style={[styles.sheetText, k.id === kind && { fontWeight: '700', color: colors.primary }]}>{t(k.label)}</Text>
                {k.id === kind ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function PickButton({
  label,
  icon,
  onPress,
  onClear,
}: {
  label: string;
  icon?: 'calendar-outline';
  onPress: () => void;
  onClear?: () => void;
}) {
  return (
    <View style={styles.pick}>
      <Pressable onPress={onPress} style={({ pressed }) => [styles.pickMain, pressed && { opacity: 0.6 }]}>
        {icon ? <Ionicons name={icon} size={17} color={colors.primary} /> : null}
        <Text style={styles.pickText} numberOfLines={1}>
          {label}
        </Text>
        {onClear ? null : <Ionicons name="chevron-down" size={15} color={colors.primary} />}
      </Pressable>
      {onClear ? (
        <Pressable onPress={onClear} hitSlop={8} style={styles.pickClear}>
          <Ionicons name="close-circle" size={19} color={colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  pickRow: { flexDirection: 'row', gap: 8 },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: radius.md, backgroundColor: colors.primarySoft },
  pickMain: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  pickText: { flex: 1, fontSize: text.sm, fontWeight: '700', color: colors.primary },
  pickClear: { paddingRight: 12 },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { flex: 1, height: 44, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabOn: { backgroundColor: colors.primary },
  tabText: { fontSize: text.sm, fontWeight: '700', color: colors.text },
  list: { padding: spacing.lg, paddingBottom: 32 },
  summary: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  count: { flexShrink: 1, fontSize: text.md, lineHeight: 21, color: colors.textSecondary, ...tabular },
  due: { fontSize: text.md, lineHeight: 21, fontWeight: '700', color: colors.text, ...tabular },
  row: { backgroundColor: colors.card, paddingHorizontal: 16 },
  rowFirst: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  rowLast: { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  rowSep: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.55)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: 20, paddingTop: 12 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 54 },
  sheetText: { fontSize: 17, color: colors.text },
});
