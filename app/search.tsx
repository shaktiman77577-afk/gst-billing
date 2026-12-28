// One search for the whole app: parties, bills (every kind) and items.
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BillRow } from '../src/components/BillRow';
import { FormHeader } from '../src/components/FormHeader';
import { SearchBar } from '../src/components/SearchBar';
import { Text } from '../src/components/Text';
import { Screen } from '../src/components/ui';
import { useApp } from '../src/context/AppContext';
import { SearchResult, searchEverything } from '../src/db/search';
import { formatQty } from '../src/db/items';
import { formatPaise } from '../src/lib/money';
import { colors, radius, tabular, text } from '../src/theme';

export default function SearchScreen() {
  const db = useSQLiteContext();
  const { t, businessId } = useApp();
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const run = useRef(0);

  useEffect(() => {
    const me = ++run.current;
    if (!businessId || !query.trim()) {
      setResult(null);
      return;
    }
    const timer = setTimeout(async () => {
      const r = await searchEverything(db, businessId, query);
      if (me === run.current) setResult(r);
    }, 180);
    return () => clearTimeout(timer);
  }, [db, businessId, query]);

  const none = result && !result.parties.length && !result.bills.length && !result.items.length;

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <FormHeader title={t('v3_search')} />
      <View style={styles.bar}>
        <SearchBar value={query} onChange={setQuery} placeholder={t('v3_searchAll')} autoFocus />
      </View>
      <Screen edges={['bottom']}>
        {!result ? <Text style={styles.hint}>{t('v3_searchHint')}</Text> : null}
        {none ? <Text style={styles.hint}>{t('v3_noResults').replace('{q}', query.trim())}</Text> : null}

        {result?.parties.length ? (
          <Group title={t('tabParties')}>
            {result.parties.map((p, i) => (
              <Row
                key={p.id}
                first={i === 0}
                title={p.name}
                sub={[p.phone, p.gstin].filter(Boolean).join(', ')}
                value={p.balance_paise ? formatPaise(Math.abs(p.balance_paise)) : ''}
                note={p.balance_paise > 0 ? t('v3_willGet') : p.balance_paise < 0 ? t('v3_willGive') : ''}
                onPress={() => router.push({ pathname: '/party/ledger', params: { id: p.id } })}
              />
            ))}
          </Group>
        ) : null}

        {result?.bills.length ? (
          <Group title={t('tabBills')}>
            {result.bills.map((b, i) => (
              <View key={b.id} style={i > 0 && styles.sep}>
                <BillRow bill={b} flat />
              </View>
            ))}
          </Group>
        ) : null}

        {result?.items.length ? (
          <Group title={t('v3_tabStock')}>
            {result.items.map((it, i) => (
              <Row
                key={it.id}
                first={i === 0}
                title={it.name}
                sub={it.item_type === 'product' ? `${t('stock')} ${formatQty(it.stock_qty)} ${it.unit}` : ''}
                value={formatPaise(it.sales_price_paise)}
                onPress={() => router.push(`/item/${it.id}`)}
              />
            ))}
          </Group>
        ) : null}
      </Screen>
    </View>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Row({
  title,
  sub,
  value,
  note,
  first,
  onPress,
}: {
  title: string;
  sub?: string;
  value?: string;
  note?: string;
  first: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.sep, pressed && { opacity: 0.7 }]}>
      <View style={styles.flex}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {sub ? (
          <Text style={styles.sub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      <View style={styles.right}>
        {value ? <Text style={styles.value}>{value}</Text> : null}
        {note ? <Text style={styles.sub}>{note}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  bar: { backgroundColor: colors.card, paddingHorizontal: 16, paddingVertical: 12 },
  hint: { fontSize: text.md, lineHeight: 19, color: colors.muted, textAlign: 'center', paddingVertical: 24 },
  group: { gap: 8 },
  groupTitle: { fontSize: text.sm, lineHeight: 20, fontWeight: '700', color: colors.muted },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10 },
  sep: { borderTopWidth: 1, borderTopColor: colors.divider },
  title: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.text },
  sub: { fontSize: text.xs, lineHeight: 18, color: colors.muted },
  right: { alignItems: 'flex-end' },
  value: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.text, ...tabular },
});
