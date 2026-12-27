// Purchase bill and purchase return share one form: a return is the same list
// of goods going the other way, without a payment.
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import type { LineDraft, PaymentMode } from '../db/invoices';
import { Item, roundQty } from '../db/items';
import {
  createPurchaseReturn,
  getPurchase,
  getPurchasePayment,
  linkablePurchases,
  PurchaseLine,
  PurchaseTax,
  purchaseTotals,
  savePurchase,
} from '../db/purchases';
import { useBusiness } from '../hooks/useBusiness';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { usePickerData } from '../hooks/usePickerData';
import { formatDate, todayIso } from '../lib/dates';
import { formatPaise, paiseToInput, toPaise } from '../lib/money';
import { colors, radius, tabular, text } from '../theme';
import { BillLineCard } from './BillLineCard';
import { DateField } from './DateField';
import { EmptyState } from './EmptyState';
import { FormHeader } from './FormHeader';
import { ItemPicker } from './ItemPicker';
import { PartyPicker } from './PartyPicker';
import { PaymentChoice, PayWhen } from './PaymentChoice';
import { Text } from './Text';
import { Button, Card, Field, Hint, Screen } from './ui';

type Line = LineDraft & { key: string };
type Supplier = { id: string; name: string; phone: string | null; gstin: string | null; state_code: string | null };
type SupplierChoice = Supplier | null | undefined; // null = cash purchase, undefined = not chosen
type Pick = Awaited<ReturnType<typeof linkablePurchases>>[number];

let keySeq = 0;
const nextKey = () => `pl${++keySeq}`;

const toLine = (l: PurchaseLine): Line => ({
  key: nextKey(),
  itemId: l.item_id,
  itemType: l.item_type,
  name: l.name,
  hsn: l.hsn,
  unit: l.unit,
  qty: l.qty,
  ratePaise: l.rate_paise,
  rateWithTax: l.rate_with_tax === 1,
  discountType: l.discount_type,
  discountValue: l.discount_value,
  gstRate: l.gst_rate,
});

export function PurchaseForm({ isReturn = false }: { isReturn?: boolean }) {
  const db = useSQLiteContext();
  const { t, businessId } = useApp();
  const business = useBusiness();
  const { id, purchaseId, partyId } = useLocalSearchParams<{ id?: string; purchaseId?: string; partyId?: string }>();
  const editId = !isReturn && id ? id : null;

  const [supplier, setSupplier] = useState<SupplierChoice>(undefined);
  const [date, setDate] = useState(todayIso());
  const [billNo, setBillNo] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState('');
  const [gstChoice, setGstChoice] = useState<boolean | null>(null); // null = decide from the supplier
  const [savedIgst, setSavedIgst] = useState<boolean | null>(null);
  const [roundOff, setRoundOff] = useState(true);
  const [when, setWhen] = useState<PayWhen>('later');
  const [partText, setPartText] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [settled, setSettled] = useState(0); // editing: paid later through Payment Out
  const [legacy, setLegacy] = useState(false);
  const [linked, setLinked] = useState<string | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [picking, setPicking] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(!editId);

  const addItem = (item: Item) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.itemId === item.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: roundQty(l.qty + 1) } : l));
      return [
        ...ls,
        {
          key: nextKey(),
          itemId: item.id,
          itemType: item.item_type,
          name: item.name,
          hsn: item.hsn,
          unit: item.unit,
          qty: 1,
          ratePaise: item.purchase_price_paise ?? item.sales_price_paise,
          rateWithTax: false,
          discountType: 'pct',
          discountValue: 0,
          gstRate: item.gst_rate,
        },
      ];
    });
    setError(null);
  };

  const pickSupplier = (p: Supplier | null) => {
    setSupplier(p);
    setSavedIgst(null); // a different supplier can be in another state
    setSupplierOpen(false);
    setError(null);
    if (!editId && (p === null || supplier === null)) setWhen(p === null ? 'full' : 'later');
  };

  const { parties, items, recentItems, loaded, expectNew } = usePickerData({ party: pickSupplier, item: addItem });
  // Suppliers first; anyone can still be picked.
  const suppliers = useMemo(
    () => [...parties].sort((a, b) => Number(b.party_type === 'supplier') - Number(a.party_type === 'supplier')),
    [parties],
  );

  /** Fills the form from a saved purchase: to edit it, or to return goods from it. */
  const fillFrom = async (sourceId: string) => {
    const data = await getPurchase(db, sourceId);
    if (!data || data.purchase.kind !== 'purchase') return;
    const { purchase: p, lines: ls } = data;
    setSupplier(
      p.party_id
        ? (parties.find((x) => x.id === p.party_id) ?? {
            id: p.party_id,
            name: p.party_name,
            phone: null,
            gstin: null,
            state_code: null,
          })
        : null,
    );
    setLines(ls.map(toLine));
    setGstChoice(p.with_gst === 1);
    setSavedIgst(p.with_gst === 1 ? p.is_igst === 1 : null);
    setRoundOff(p.round_off === 1);
    setBillNo(p.supplier_bill_no ?? '');
    if (isReturn) {
      setLinked(p.id);
      setPicking(false);
      setError(null);
      return;
    }
    setDate(p.purchase_date);
    setNote(p.note ?? '');
    if (p.on_account === 0) {
      // From before payment tracking: these were treated as paid.
      setLegacy(true);
      setWhen('full');
    } else {
      const pay = await getPurchasePayment(db, p.id);
      const now = pay?.amount_paise ?? 0;
      setSettled(Math.max(0, p.paid_paise - now));
      if (pay) {
        setMode(pay.mode);
        if (p.paid_paise >= p.total_paise) setWhen('full');
        else {
          setWhen('part');
          setPartText(paiseToInput(now));
        }
      }
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (!loaded || started.current) return;
    started.current = true;
    const source = editId ?? (isReturn ? purchaseId : null);
    if (source) void fillFrom(source).finally(() => setReady(true));
    else if (partyId) {
      const p = parties.find((x) => x.id === partyId);
      if (p) setSupplier(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(() => {
    if (isReturn && businessId) linkablePurchases(db, businessId).then(setPicks);
  }, [db, businessId, isReturn]);

  // A supplier with a GSTIN normally gives a GST bill.
  const withGst = gstChoice ?? (business?.gst_registered === 1 && !!supplier?.gstin);
  const isIgst = savedIgst ?? (!!supplier?.state_code && !!business && supplier.state_code !== business.state_code);
  const tax: PurchaseTax = { withGst, isIgst, roundOff };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const totals = useMemo(() => purchaseTotals(lines, tax), [lines, withGst, isIgst, roundOff]);
  const taxTotal = totals.cgstPaise + totals.sgstPaise + totals.igstPaise;

  const paidNow = (total: number) => {
    const open = Math.max(0, total - settled);
    return when === 'full' ? open : when === 'part' ? (toPaise(partText) ?? 0) : 0;
  };
  const left = totals.totalPaise - settled - paidNow(totals.totalPaise);

  const snapshot = JSON.stringify([
    supplier?.id ?? supplier,
    lines.map(({ key: _key, ...l }) => l),
    editId ? [date, billNo, note, gstChoice, roundOff, when, partText, mode] : null,
  ]);
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    if (ready && baseline.current === null) baseline.current = snapshot;
  }, [ready, snapshot]);
  const dirty = ready && baseline.current !== null && snapshot !== baseline.current && (!!editId || lines.length > 0);
  const allowLeave = useDiscardGuard(dirty);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of lines) if (l.itemId) c[l.itemId] = (c[l.itemId] ?? 0) + l.qty;
    return c;
  }, [lines]);

  const removeOne = (item: Item) =>
    setLines((ls) =>
      ls
        .map((l) => (l.itemId === item.id ? { ...l, qty: Math.max(0, roundQty(l.qty - 1)) } : l))
        .filter((l) => l.itemId !== item.id || l.qty > 0),
    );
  const setItemQty = (item: Item, qty: number) =>
    setLines((ls) => ls.map((l) => (l.itemId === item.id ? { ...l, qty: Math.max(0, roundQty(qty)) } : l)));
  const closeItems = () => {
    setItemsOpen(false);
    setLines((ls) => (ls.some((l) => l.qty <= 0) ? ls.filter((l) => l.qty > 0) : ls));
  };

  const onSave = async () => {
    if (supplier === undefined) return setError(t('pur_errNoSupplier'));
    const valid = lines.filter((l) => l.qty > 0);
    if (valid.length === 0) return setError(t(isReturn ? 'errNothingReturnedPR' : 'pur_errNoItems'));
    if (!businessId || !business || !ready) return;
    const total = purchaseTotals(valid, tax).totalPaise;
    const paid = paidNow(total);
    if (!isReturn && paid > Math.max(0, total - settled)) return setError(t('errReceived'));
    setError(null);
    setSaving(true);
    try {
      const common = {
        businessId,
        purchaseDate: date,
        partyId: supplier?.id ?? null,
        partyName: supplier?.name ?? t('pur_cashPurchase'),
        supplierBillNo: billNo.trim() || null,
        note: note.trim() || null,
        lines: valid,
        tax,
      };
      if (isReturn) await createPurchaseReturn(db, common);
      else await savePurchase(db, { ...common, purchaseId: editId, paidPaise: paid, paymentMode: mode });
      allowLeave();
      router.back();
    } catch (e) {
      setError(`${t('somethingWrong')} (${String((e as Error)?.message ?? e)})`);
    } finally {
      setSaving(false);
    }
  };

  const openNew = (path: '/party/new' | '/item/new') => {
    expectNew(path === '/party/new' ? 'party' : 'item');
    setSupplierOpen(false);
    setItemsOpen(false);
    router.push(path);
  };

  const payNote =
    when === 'full'
      ? t('v3_purFullNote').replace('{amount}', formatPaise(paidNow(totals.totalPaise)))
      : left < 0
        ? t('errReceived')
        : when === 'part'
          ? t('v3_payPartNote').replace('{amount}', formatPaise(left))
          : supplier && left > 0
            ? t('v3_purLaterNote').replace('{amount}', formatPaise(left))
            : null;

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <FormHeader title={isReturn ? t('newPurchaseReturn') : editId ? t('pur_editPurchase') : t('pur_newPurchase')} />
      <Screen
        edges={['bottom']}
        error={error}
        footer={
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <Text style={styles.footerTotal} numberOfLines={1} adjustsFontSizeToFit>
                {formatPaise(totals.totalPaise)}
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                {taxTotal > 0 ? t('v3_includesGst').replace('{amount}', formatPaise(taxTotal)) : t('totalAmount')}
              </Text>
            </View>
            <View style={{ flex: 1.2 }}>
              <Button label={t(isReturn ? 'savePurchaseReturn' : 'pur_savePurchase')} onPress={onSave} loading={saving} />
            </View>
          </View>
        }
      >
        {isReturn ? (
          <Card>
            <Hint>{t('purchaseReturnHint')}</Hint>
            <Button
              variant="outline"
              icon="link-outline"
              label={linked ? t('changePurchase') : t('linkPurchase')}
              onPress={() => setPicking(true)}
            />
          </Card>
        ) : null}

        {/* Supplier */}
        <Card>
          {supplier === undefined ? (
            <Button variant="outline" icon="person-add-outline" label={t('pur_selectSupplier')} onPress={() => setSupplierOpen(true)} />
          ) : (
            <View style={styles.head}>
              <View style={styles.flex}>
                <Text style={styles.party} numberOfLines={2}>
                  {supplier ? supplier.name : t('pur_cashPurchase')}
                </Text>
                {supplier?.gstin || supplier?.phone ? (
                  <Text style={styles.sub}>{[supplier.gstin, supplier.phone].filter(Boolean).join(', ')}</Text>
                ) : null}
              </View>
              <Pressable onPress={() => setSupplierOpen(true)} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
                <Text style={styles.smallText}>{t('v3_change')}</Text>
              </Pressable>
            </View>
          )}
          <View style={styles.row}>
            <View style={styles.flex}>
              <Field label={t('pur_supplierBillNo')} value={billNo} onChangeText={setBillNo} autoCorrect={false} autoCapitalize="characters" />
            </View>
            <DateField label={t('pur_date')} value={date} onChange={(d) => d && setDate(d)} />
          </View>
        </Card>

        {/* Items */}
        <Card style={lines.length ? { paddingTop: 4 } : undefined}>
          {lines.map((l, i) => (
            <BillLineCard
              key={l.key}
              line={l}
              result={totals.lines[i]}
              applyGst={withGst}
              onChange={(patch) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, ...patch } : x)))}
              onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            />
          ))}
          <Button variant="outline" icon="add" label={t('v3_addItem')} onPress={() => setItemsOpen(true)} />
        </Card>

        {/* GST, totals */}
        <Card>
          <View style={styles.switchRow}>
            <View style={styles.flex}>
              <Text style={styles.switchText}>{t('v3_gstBill')}</Text>
              <Text style={styles.sub}>{t('v3_gstBillHint')}</Text>
            </View>
            <Toggle value={withGst} onChange={setGstChoice} />
          </View>
          {lines.length > 0 ? (
            <>
              <View style={styles.switchRow}>
                <Text style={[styles.flex, styles.switchText]}>{t('roundOff')}</Text>
                <Toggle value={roundOff} onChange={setRoundOff} />
              </View>
              <SumRow label={t('taxableAmount')} value={formatPaise(totals.taxablePaise)} />
              {totals.cgstPaise > 0 ? <SumRow label="CGST" value={formatPaise(totals.cgstPaise)} /> : null}
              {totals.sgstPaise > 0 ? <SumRow label="SGST" value={formatPaise(totals.sgstPaise)} /> : null}
              {totals.igstPaise > 0 ? <SumRow label="IGST" value={formatPaise(totals.igstPaise)} /> : null}
              {isReturn ? null : <Text style={styles.sub}>{t('pur_stockNote')}</Text>}
            </>
          ) : null}
        </Card>

        {/* Payment */}
        {!isReturn && lines.length > 0 ? (
          <Card>
            {legacy ? <Text style={styles.warn}>{t('v3_oldPurchaseNote')}</Text> : null}
            <PaymentChoice
              title={t('v3_payMade')}
              when={when}
              onWhen={setWhen}
              amountText={partText}
              onAmount={setPartText}
              mode={mode}
              onMode={setMode}
              note={payNote}
            />
          </Card>
        ) : null}

        <Card>
          <Field label={t('notes')} optionalLabel={t('optional')} value={note} onChangeText={setNote} multiline />
        </Card>
      </Screen>

      <PartyPicker
        visible={supplierOpen}
        parties={suppliers}
        onClose={() => setSupplierOpen(false)}
        onPick={pickSupplier}
        onAddNew={() => openNew('/party/new')}
        nullLabel={t('pur_cashPurchase')}
        nullHint={t('pur_cashPurchaseHint')}
      />
      <ItemPicker
        visible={itemsOpen}
        items={items}
        counts={counts}
        recent={recentItems}
        onClose={closeItems}
        onAdd={addItem}
        onRemoveOne={removeOne}
        onSetQty={setItemQty}
        onAddNew={() => openNew('/item/new')}
      />
      <Modal visible={picking} animationType="slide" onRequestClose={() => setPicking(false)}>
        <SafeAreaView style={styles.page}>
          <FlatList
            data={picks}
            keyExtractor={(p) => p.id}
            contentContainerStyle={styles.pickList}
            ListHeaderComponent={
              <View style={styles.pickHead}>
                <Text style={styles.pickTitle}>{t('linkPurchase')}</Text>
                <Pressable onPress={() => setPicking(false)} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
                  <Text style={styles.smallText}>{t('cancel')}</Text>
                </Pressable>
              </View>
            }
            ListEmptyComponent={<EmptyState icon="bag-handle-outline" title={t('noPurchasesToLink')} hint="" />}
            renderItem={({ item: p }) => (
              <Pressable onPress={() => void fillFrom(p.id)} style={({ pressed }) => [styles.pick, pressed && styles.pressed]}>
                <View style={styles.flex}>
                  <Text style={styles.switchText} numberOfLines={1}>
                    {p.party_name}
                  </Text>
                  <Text style={styles.sub}>{[p.supplier_bill_no, formatDate(p.purchase_date)].filter(Boolean).join(', ')}</Text>
                </View>
                <Text style={styles.pickAmt}>{formatPaise(p.total_paise)}</Text>
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch
      value={value}
      onValueChange={onChange}
      trackColor={{ true: colors.primary, false: colors.borderStrong }}
      thumbColor={colors.white}
    />
  );
}

function SumRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.sumRow}>
      <Text style={styles.sumLabel}>{label}</Text>
      <Text style={styles.sumValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  party: { fontSize: text.lg, lineHeight: 23, fontWeight: '700', color: colors.text },
  sub: { fontSize: text.xs, lineHeight: 19, color: colors.muted },
  warn: { fontSize: text.xs, lineHeight: 18, color: '#7A3E06', backgroundColor: '#FEF3DC', padding: 10, borderRadius: radius.sm },
  small: { height: 44, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  smallText: { fontSize: text.sm, fontWeight: '700', color: colors.primary },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  switchText: { fontSize: text.md, lineHeight: 21, fontWeight: '500', color: colors.text },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  sumLabel: { flexShrink: 1, fontSize: text.sm, lineHeight: 20, color: colors.muted },
  sumValue: { fontSize: text.sm, lineHeight: 20, color: colors.text, ...tabular },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  footerTotal: { fontSize: text.xxl, lineHeight: 30, fontWeight: '700', color: colors.text, ...tabular },
  pickList: { padding: 16, gap: 8 },
  pickHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  pickTitle: { flex: 1, fontSize: text.xl, lineHeight: 26, fontWeight: '700', color: colors.text },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, padding: 12, borderRadius: radius.md, backgroundColor: colors.card },
  pickAmt: { fontSize: text.md, fontWeight: '700', color: colors.text, ...tabular },
});
