import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { PartyWithBalance } from '../db/parties';
import { formatPaise } from '../lib/money';
import { colors, radius, text } from '../theme';
import { SearchBar } from './SearchBar';
import { IconChip, KeyboardSpace, Overline } from './ui';

type Props = {
  visible: boolean;
  parties: PartyWithBalance[];
  recent?: number; // how many rows at the top are "used recently"
  onClose: () => void;
  onPick: (party: PartyWithBalance | null) => void; // null = cash (sale / purchase)
  onAddNew: () => void;
  nullLabel?: string; // override for the cash row (defaults to t('cashSale'))
  nullHint?: string; // defaults to t('cashSaleHint')
  hideNull?: boolean; // no cash row (payments always need a party)
};

export function PartyPicker({ visible, parties, recent = 0, onClose, onPick, onAddNew, nullLabel, nullHint, hideNull }: Props) {
  const { t } = useApp();
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? parties.filter((p) => p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q)) : parties;
  }, [parties, query]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <KeyboardSpace>
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>{t('selectParty')}</Text>
        </View>
        <View style={styles.searchWrap}>
          <SearchBar value={query} onChange={setQuery} placeholder={t('searchParties')} />
        </View>
        <FlatList
          data={list}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.topActions}>
              {hideNull ? null : (
              <Pressable style={styles.special} onPress={() => onPick(null)}>
                <IconChip icon="cash-outline" bg={colors.successSoft} fg={colors.success} />
                <View style={styles.flex}>
                  <Text style={styles.name}>{nullLabel ?? t('cashSale')}</Text>
                  <Text style={styles.sub}>{nullHint ?? t('cashSaleHint')}</Text>
                </View>
              </Pressable>
              )}
              <Pressable style={styles.special} onPress={onAddNew}>
                <IconChip icon="person-add-outline" />
                <Text style={[styles.name, { color: colors.primary }]}>{t('newPartyShort')}</Text>
              </Pressable>
            </View>
          }
          renderItem={({ item, index }) => (
            <>
            {!query && recent > 0 && (index === 0 || index === recent) ? (
              <Overline style={styles.group}>{index === 0 ? t('v3_recent') : t('v3_allNames')}</Overline>
            ) : null}
            <Pressable style={styles.row} onPress={() => onPick(item)}>
              <View style={styles.avatar}>
                <Text style={styles.initial}>{item.name.trim().charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {[item.phone, item.gstin].filter(Boolean).join(' · ') || (item.party_type === 'supplier' ? t('supplier') : t('customer'))}
                </Text>
              </View>
              {item.balance_paise !== 0 ? (
                <Text style={[styles.bal, { color: item.balance_paise > 0 ? colors.success : colors.danger }]}>
                  {formatPaise(Math.abs(item.balance_paise))}
                </Text>
              ) : null}
            </Pressable>
            </>
          )}
        />
        </KeyboardSpace>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: 6, marginBottom: 6 },
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, backgroundColor: colors.card },
  title: { fontSize: text.xl, fontWeight: '700', color: colors.text },
  searchWrap: { padding: 12, backgroundColor: colors.card },
  list: { padding: 12, gap: 8, paddingBottom: 40 },
  topActions: { gap: 8, marginBottom: 6 },
  special: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { fontSize: text.md, fontWeight: '800', color: colors.primary },
  name: { fontSize: text.md, fontWeight: '600', color: colors.text },
  sub: { fontSize: text.sm, color: colors.muted, marginTop: 1 },
  bal: { fontSize: text.sm, fontWeight: '700' },
});
