import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './Text';
import { useApp } from '../context/AppContext';
import { formatQty, GST_RATES, roundQty } from '../db/items';
import { LineDraft } from '../db/invoices';
import { LineResult } from '../lib/gst';
import { haptic } from '../lib/haptics';
import { formatPaise, paiseToInput, toPaise } from '../lib/money';
import { colors, radius, tabular, text } from '../theme';
import { Accordion, Foldable } from './motion';
import { Chips } from './ui';

type Props = {
  line: LineDraft;
  result: LineResult;
  applyGst: boolean;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
};

// Quantity accepts up to 3 decimals (e.g. 1.24 KG). Shared with ItemPicker.
export const QTY_PATTERN = /^\d*\.?\d{0,3}$/;

const discountText = (l: LineDraft) =>
  l.discountValue ? (l.discountType === 'amt' ? paiseToInput(l.discountValue) : String(l.discountValue)) : '';

/** One item on a bill: name and amount on the left, quantity on the right. Tap the name to change rate, discount or GST. */
export function BillLineCard({ line, result, applyGst, onChange, onRemove }: Props) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [folding, setFolding] = useState(false); // on its way out
  const [qtyText, setQtyText] = useState(formatQty(line.qty));
  const [rateText, setRateText] = useState(paiseToInput(line.ratePaise));
  const [discText, setDiscText] = useState(discountText(line));

  // Qty and discount can also change from outside (item picker, "discount on
  // all items"); keep the boxes in sync without disturbing typing.
  useEffect(() => {
    setQtyText((txt) => (Number(txt) === line.qty ? txt : formatQty(line.qty)));
  }, [line.qty]);
  useEffect(() => {
    setDiscText((txt) => {
      const typed = line.discountType === 'amt' ? (toPaise(txt) ?? 0) : Number(txt) || 0;
      return typed === line.discountValue ? txt : discountText(line);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line.discountValue, line.discountType]);

  const step = (d: number) => {
    const next = roundQty(line.qty + d);
    if (next <= 0) return; // the last one is taken off with the bin, never by accident
    haptic.tick();
    setQtyText(formatQty(next));
    onChange({ qty: next });
  };

  const remove = () => {
    haptic.tap();
    setFolding(true);
  };

  const onDiscount = (value: string, type = line.discountType) => {
    setDiscText(value);
    if (type === 'pct') {
      const n = Number(value);
      onChange({ discountType: 'pct', discountValue: Number.isFinite(n) ? Math.min(Math.max(n, 0), 100) : 0 });
    } else {
      onChange({ discountType: 'amt', discountValue: toPaise(value) ?? 0 });
    }
  };

  const sub = [
    t('v3_perUnit').replace('{rate}', formatPaise(line.ratePaise)).replace('{unit}', line.unit),
    applyGst && line.gstRate > 0
      ? (line.rateWithTax ? t('v3_gstIncl') : t('v3_gstExtra')).replace('{rate}', String(line.gstRate))
      : null,
    result.discountPaise > 0 ? t('v3_discountShort').replace('{amount}', formatPaise(result.discountPaise)) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Foldable style={styles.wrap} folding={folding} onFolded={onRemove}>
      <View style={styles.top}>
        <Pressable
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          style={({ pressed }) => [styles.info, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.name} numberOfLines={2}>
            {line.name}
          </Text>
          <Text style={styles.sub}>{sub}</Text>
          <View style={styles.amountRow}>
            <Text style={styles.amount}>{formatPaise(result.amountPaise)}</Text>
            <Text style={styles.edit}>{t('edit')}</Text>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={colors.primary} />
          </View>
        </Pressable>
        <View style={styles.stepper}>
          <Pressable
            onPress={() => (line.qty > 1 ? step(-1) : remove())}
            accessibilityLabel={line.qty > 1 ? `${t('v3_less')} ${line.name}` : `${t('v3_removeItem')} ${line.name}`}
            style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.6 }]}
          >
            <Ionicons
              name={line.qty > 1 ? 'remove' : 'trash-outline'}
              size={line.qty > 1 ? 22 : 19}
              color={line.qty > 1 ? colors.primary : colors.danger}
            />
          </Pressable>
          <TextInput
            value={qtyText}
            onChangeText={(v) => {
              if (!QTY_PATTERN.test(v)) return;
              setQtyText(v);
              onChange({ qty: Number(v) || 0 });
            }}
            keyboardType="decimal-pad"
            style={styles.qtyInput}
            selectTextOnFocus
          />
          <Pressable
            onPress={() => step(1)}
            accessibilityLabel={`${t('v3_more')} ${line.name}`}
            style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name="add" size={22} color={colors.primary} />
          </Pressable>
        </View>
      </View>

      <Accordion open={open} style={styles.editor}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.label}>{t('rate')} (₹)</Text>
              <TextInput
                value={rateText}
                onChangeText={(v) => {
                  setRateText(v);
                  const p = toPaise(v);
                  if (p !== null || !v) onChange({ ratePaise: p ?? 0 });
                }}
                keyboardType="decimal-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.flex}>
              <Text style={styles.label}>
                {t('discount')} ({line.discountType === 'pct' ? '%' : '₹'})
              </Text>
              <View style={styles.discRow}>
                <TextInput
                  value={discText}
                  onChangeText={(v) => onDiscount(v)}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={colors.faint}
                  style={[styles.input, styles.flex]}
                />
                <Pressable
                  onPress={() => onDiscount(discText, line.discountType === 'pct' ? 'amt' : 'pct')}
                  style={styles.unitToggle}
                >
                  <Text style={styles.unitText}>{line.discountType === 'pct' ? '%' : '₹'}</Text>
                  <Ionicons name="swap-horizontal" size={13} color={colors.primary} />
                </Pressable>
              </View>
            </View>
          </View>
          {applyGst ? (
            <>
              <Text style={styles.label}>{t('gstRate')}</Text>
              <Chips
                options={[...new Set([...GST_RATES, line.gstRate])]
                  .sort((a, b) => a - b)
                  .map((r) => ({ value: String(r), label: `${r}%` }))}
                value={String(line.gstRate)}
                onChange={(v) => onChange({ gstRate: Number(v) })}
              />
              <Chips
                options={[
                  { value: 'with', label: t('withTax') },
                  { value: 'without', label: t('withoutTax') },
                ]}
                value={line.rateWithTax ? 'with' : 'without'}
                onChange={(v) => onChange({ rateWithTax: v === 'with' })}
              />
            </>
          ) : null}
          <Pressable onPress={remove} style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
            <Ionicons name="trash-outline" size={17} color={colors.danger} />
            <Text style={styles.removeText}>{t('v3_removeItem')}</Text>
          </Pressable>
      </Accordion>
    </Foldable>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: 1, borderBottomColor: colors.divider, paddingVertical: 10 },
  flex: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  info: { flex: 1, minWidth: 0 },
  name: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.text },
  sub: { fontSize: text.xs, lineHeight: 18, color: colors.muted, ...tabular },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  amount: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.text, marginRight: 8, ...tabular },
  edit: { fontSize: text.xs, fontWeight: '700', color: colors.primary },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: radius.md + 2 },
  stepBtn: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  qtyInput: {
    width: 50,
    textAlign: 'center',
    fontWeight: '700',
    fontSize: 15,
    color: colors.text,
    paddingVertical: 6,
    paddingHorizontal: 0,
  },
  editor: { gap: 10, marginTop: 10, backgroundColor: colors.background, borderRadius: radius.md, padding: 12 },
  row: { flexDirection: 'row', gap: 10 },
  label: { fontSize: text.xs, fontWeight: '500', color: colors.muted, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    minHeight: 42,
    fontSize: 14,
    color: colors.text,
  },
  discRow: { flexDirection: 'row', gap: 6 },
  unitToggle: {
    width: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitText: { fontWeight: '700', color: colors.primary, fontSize: text.md },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, alignSelf: 'flex-start' },
  removeText: { fontSize: text.sm, fontWeight: '700', color: colors.danger },
});
