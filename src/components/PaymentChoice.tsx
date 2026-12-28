// "Payment received?" — Full, Part or Later. Used on sale and purchase bills.
import { StyleSheet, View } from 'react-native';
import { useApp } from '../context/AppContext';
import { PaymentMode } from '../db/invoices';
import { haptic } from '../lib/haptics';
import { colors, radius, text } from '../theme';
import { Press } from './motion';
import { Text } from './Text';
import { Chips, Field } from './ui';

export type PayWhen = 'full' | 'part' | 'later';
export const PAYMENT_MODES: PaymentMode[] = ['cash', 'upi', 'card', 'bank', 'cheque'];

export function PaymentChoice({
  title,
  when,
  onWhen,
  amountText,
  onAmount,
  mode,
  onMode,
  note,
}: {
  title: string;
  when: PayWhen;
  onWhen: (w: PayWhen) => void;
  amountText: string;
  onAmount: (v: string) => void;
  mode: PaymentMode;
  onMode: (m: PaymentMode) => void;
  note?: string | null;
}) {
  const { t } = useApp();
  const options: { id: PayWhen; label: string }[] = [
    { id: 'full', label: t('v3_payFull') },
    { id: 'part', label: t('v3_payPart') },
    { id: 'later', label: t('v3_payLater') },
  ];
  return (
    <>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = o.id === when;
          return (
            <Press
              key={o.id}
              onPress={() => {
                haptic.tick();
                onWhen(o.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.btn, on && styles.btnOn]}
            >
              <Text style={[styles.btnText, on && { color: colors.white }]} numberOfLines={1}>
                {o.label}
              </Text>
            </Press>
          );
        })}
      </View>
      {when === 'part' ? (
        <Field label={`${t('v3_chargesAmount')} (₹)`} placeholder="0" value={amountText} onChangeText={onAmount} keyboardType="decimal-pad" />
      ) : null}
      {when !== 'later' ? (
        <Chips options={PAYMENT_MODES.map((m) => ({ value: m, label: t(m) }))} value={mode} onChange={onMode} />
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.text },
  row: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, height: 42, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  btnOn: { backgroundColor: colors.primary },
  btnText: { fontSize: text.md, fontWeight: '700', color: colors.text },
  note: { fontSize: text.sm, lineHeight: 20, color: colors.textSecondary },
});
