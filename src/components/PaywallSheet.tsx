import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { Button } from './ui';
import { useApp } from '../context/AppContext';
import { useMembership } from '../hooks/useMembership';
import { formatPaise } from '../lib/money';
import { savePercent } from '../lib/plans';
import { colors, radius } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

export function PaywallSheet({ visible, onClose }: Props) {
  const { t } = useApp();
  const { config } = useMembership();

  const goPlans = () => {
    onClose();
    router.push('/settings/membership');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropPress} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.iconWrap}>
            <Ionicons name="lock-closed" size={30} color={colors.primary} />
          </View>
          <Text style={styles.title}>{t('mem_pwTitle').replace('{limit}', String(config.free_bills_per_month))}</Text>
          <Text style={styles.body}>{t('mem_pwBody')}</Text>

          <View style={styles.priceRow}>
            {config.plans.map((p) => {
              const pct = savePercent(p, config.plans);
              return (
                <View key={p.id} style={styles.priceTile}>
                  <Text style={styles.priceLabel}>{t('v3_months').replace('{n}', String(p.months))}</Text>
                  <Text style={styles.priceValue}>{formatPaise(p.price_paise)}</Text>
                  {pct > 0 ? (
                    <View style={styles.saveBadge}>
                      <Text style={styles.saveText}>{t('v3_savePct').replace('{p}', String(pct))}</Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>

          <View style={styles.feats}>
            {(['mem_featUnlimited', 'mem_featThemes', 'mem_featWhiteLabel'] as const).map((k) => (
              <View key={k} style={styles.feat}>
                <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                <Text style={styles.featText}>{t(k)}</Text>
              </View>
            ))}
          </View>

          <Button icon="star-outline" label={t('mem_pwUpgrade')} onPress={goPlans} />
          <Button variant="text" label={t('mem_pwLater')} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.55)' },
  backdropPress: { flex: 1 },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 20,
    paddingBottom: 28,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 4,
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: radius.lg,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  title: { fontSize: 18, fontWeight: '800', color: colors.text, textAlign: 'center' },
  body: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 18 },
  priceRow: { flexDirection: 'row', gap: 12 },
  priceTile: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryTint,
  },
  priceLabel: { fontSize: 12, fontWeight: '700', color: colors.muted },
  priceValue: { fontSize: 17, fontWeight: '800', color: colors.primary },
  saveBadge: { backgroundColor: colors.successSoft, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  saveText: { fontSize: 10, fontWeight: '800', color: colors.success },
  feats: { gap: 6 },
  feat: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  featText: { fontSize: 14, color: colors.text },
});
