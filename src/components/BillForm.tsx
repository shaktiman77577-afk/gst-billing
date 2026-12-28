import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { BillLineCard } from './BillLineCard';
import { DateField } from './DateField';
import { FormHeader } from './FormHeader';
import { ItemPicker } from './ItemPicker';
import { PartyPicker } from './PartyPicker';
import { PaymentChoice, PayWhen } from './PaymentChoice';
import { PaywallSheet } from './PaywallSheet';
import { Accordion, Money } from './motion';
import { Text } from './Text';
import { Button, Card, Chips, Field, Screen } from './ui';
import { useApp } from '../context/AppContext';
import { stateName } from '../data/states';
import {
  advanceAvailable,
  DocType,
  DUPLICATE_INVOICE_NO,
  getInvoice,
  getInvoicePayment,
  LineDraft,
  nextInvoiceNo,
  PaymentMode,
  saveInvoice,
} from '../db/invoices';
import { CHALLAN_HAS_BILL, nextChallanNo, saveChallan } from '../db/challans';
import { Item, roundQty } from '../db/items';
import { nextProformaNo, saveProforma } from '../db/proformas';
import { nextQuotationNo, saveQuotation } from '../db/quotations';
import { StringKey } from '../i18n/strings';
import { useBusiness } from '../hooks/useBusiness';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { useMembership } from '../hooks/useMembership';
import { usePickerData } from '../hooks/usePickerData';
import { formatDate, fromIsoDate, todayIso, toIsoDate } from '../lib/dates';
import { amountInWords, calcBill } from '../lib/gst';
import { formatPaise, paiseToInput, toPaise } from '../lib/money';
import { colors, radius, tabular, text } from '../theme';

type Line = LineDraft & { key: string };

/** The party details a bill needs — from the party list, or kept on an old bill. */
type BillParty = {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  state_code: string | null;
  billing_address: string | null;
  shipping_address: string | null;
  same_shipping: number;
  balance_paise: number;
};
type PartyChoice = BillParty | null | undefined; // null = Cash Sale, undefined = not chosen

// new, edit, save
const titles: Record<DocType, [StringKey, StringKey, StringKey]> = {
  tax_invoice: ['newBill', 'editBill', 'saveBill'],
  bill_of_supply: ['newBill', 'editBill', 'saveBill'],
  quotation: ['q_newQuotation', 'q_editQuotation', 'q_saveQuotation'],
  delivery_challan: ['ch_newChallan', 'ch_editChallan', 'ch_saveChallan'],
  proforma: ['pf_newProforma', 'pf_editProforma', 'pf_saveProforma'],
};

let keySeq = 0;
const nextKey = () => `l${++keySeq}`;

const addDays = (iso: string, days: number) => {
  const d = fromIsoDate(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
};

/** The form for every document that lists items for a customer. */
export function BillForm({ kind }: { kind?: 'quotation' | 'delivery_challan' | 'proforma' }) {
  const db = useSQLiteContext();
  const { t, businessId } = useApp();
  const business = useBusiness();
  const mem = useMembership();
  const {
    id,
    partyId: presetPartyId,
    type,
    copy,
  } = useLocalSearchParams<{ id?: string; partyId?: string; type?: string; copy?: string }>();
  const editId = id && id !== 'new' ? id : null;
  const sourceId = editId ?? copy ?? null; // bill whose details fill the form

  const [party, setParty] = useState<PartyChoice>(undefined);
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [chargesLabel, setChargesLabel] = useState('');
  const [chargesText, setChargesText] = useState('');
  const [chargesTaxed, setChargesTaxed] = useState(false);
  const [roundOff, setRoundOff] = useState(true);
  const [when, setWhen] = useState<PayWhen>('later');
  const [partText, setPartText] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [settled, setSettled] = useState(0); // editing: already covered by other payments and returns
  const [advance, setAdvance] = useState(0);
  const [useAdvance, setUseAdvance] = useState(true);
  const [showNumber, setShowNumber] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const [allDisc, setAllDisc] = useState('');
  const [poNo, setPoNo] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [notes, setNotes] = useState('');
  const [savedType, setSavedType] = useState<DocType | null>(null);
  const [partyOpen, setPartyOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sourceReady, setSourceReady] = useState(!sourceId);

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
          ratePaise: item.sales_price_paise,
          rateWithTax: item.sales_price_with_tax === 1,
          discountType: 'pct',
          discountValue: 0,
          gstRate: item.gst_rate,
        },
      ];
    });
    setError(null);
  };

  const pickParty = (p: BillParty | null) => {
    setParty(p);
    setPartyOpen(false);
    setError(null);
    // Cash sale is usually paid on the spot; a named party usually is not.
    if (!editId && (p === null || party === null)) setWhen(p === null ? 'full' : 'later');
  };

  const { parties, items, recentParties, recentItems, loaded, expectNew } = usePickerData({
    party: pickParty,
    item: addItem,
  });

  // Fill the form from the bill being edited or copied.
  const loadedSource = useRef(false);
  useEffect(() => {
    if (!sourceId || !loaded || loadedSource.current) return;
    loadedSource.current = true;
    (async () => {
      const data = await getInvoice(db, sourceId);
      if (!data) {
        setSourceReady(true);
        return;
      }
      const { invoice: inv, lines: ls } = data;
      setSavedType(inv.doc_type);
      setLines(
        ls.map((l) => ({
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
        })),
      );
      const known = parties.find((p) => p.id === inv.party_id);
      if (!inv.party_id) setParty(null);
      else if (known) setParty(known);
      else if (editId) {
        // The party was deleted since: keep what the bill itself remembers.
        setParty({
          id: inv.party_id,
          name: inv.party_name,
          phone: inv.party_phone,
          gstin: inv.party_gstin,
          state_code: inv.party_state_code,
          billing_address: inv.billing_address,
          shipping_address: inv.shipping_address,
          same_shipping: 0,
          balance_paise: 0,
        });
      }
      setChargesLabel(inv.charges_label ?? '');
      setChargesText(paiseToInput(inv.charges_paise || null));
      setChargesTaxed(inv.charges_gst_rate > 0);
      setRoundOff(inv.round_off === 1);
      setNotes(inv.notes ?? '');
      if (editId) {
        setInvoiceNo(inv.invoice_no);
        setInvoiceDate(inv.invoice_date);
        setDueDate(inv.due_date);
        setPoNo(inv.po_no ?? '');
        setVehicleNo(inv.vehicle_no ?? '');
        setShowExtras(Boolean(inv.po_no || inv.vehicle_no || inv.notes || inv.charges_paise || inv.due_date));
        const pay = await getInvoicePayment(db, editId);
        const now = pay?.amount_paise ?? 0;
        const other = inv.received_paise - now + inv.credited_paise;
        setSettled(Math.max(0, other));
        if (pay) {
          setMode(pay.mode);
          if (now + other >= inv.total_paise) setWhen('full');
          else {
            setWhen('part');
            setPartText(paiseToInput(now));
          }
        }
      } else {
        setShowExtras(Boolean(inv.notes || inv.charges_paise));
        if (!inv.party_id) setWhen('full');
      }
      setSourceReady(true);
    })();
  }, [db, sourceId, editId, loaded, parties]);

  // New bill started from a party's khata: pick that party.
  useEffect(() => {
    if (sourceId || !presetPartyId || party !== undefined) return;
    const p = parties.find((x) => x.id === presetPartyId);
    if (p) setParty(p);
  }, [sourceId, presetPartyId, parties, party]);

  const docType: DocType =
    kind ??
    (savedType && (editId || savedType === 'quotation')
      ? savedType
      : type === 'quotation'
        ? 'quotation'
        : business?.gst_registered
          ? 'tax_invoice'
          : 'bill_of_supply');
  // Only a real bill takes money, uses the advance and has a hand-typed number.
  const isBill = docType === 'tax_invoice' || docType === 'bill_of_supply';
  const isChallan = docType === 'delivery_challan';
  // Quotations and proformas follow the business's GST treatment (they usually
  // become tax invoices). A challan never carries GST.
  const applyGst = docType === 'tax_invoice' || (!isBill && !isChallan && business?.gst_registered === 1);
  const placeOfSupply = (party && party.state_code) || business?.state_code || '';
  const isIgst = applyGst && !!business && placeOfSupply !== business.state_code;

  // Money this party paid earlier that is not on any bill yet.
  const partyKey = party?.id ?? null;
  useEffect(() => {
    let alive = true;
    if (!partyKey || editId || !isBill) {
      setAdvance(0);
      return;
    }
    advanceAvailable(db, partyKey).then((n) => alive && setAdvance(n));
    return () => {
      alive = false;
    };
  }, [db, partyKey, editId, isBill]);

  // New bill: preview the next number, until the user types one by hand.
  const numberTouched = useRef(false);
  useEffect(() => {
    if (editId || !business || !businessId || numberTouched.current) return;
    let alive = true;
    const set = (no: string) => {
      if (alive && !numberTouched.current) setInvoiceNo(no);
    };
    if (docType === 'quotation') nextQuotationNo(db, businessId, invoiceDate).then((n) => set(n.quotationNo));
    else if (docType === 'delivery_challan') nextChallanNo(db, businessId, invoiceDate).then((n) => set(n.challanNo));
    else if (docType === 'proforma') nextProformaNo(db, businessId, invoiceDate).then((n) => set(n.proformaNo));
    else nextInvoiceNo(db, businessId, business.invoice_prefix, invoiceDate).then((n) => set(n.invoiceNo));
    return () => {
      alive = false;
    };
  }, [db, editId, business, businessId, invoiceDate, docType]);

  const chargesPaise = toPaise(chargesText) ?? 0;
  const topRate = applyGst ? lines.reduce((m, l) => (l.qty > 0 ? Math.max(m, l.gstRate) : m), 0) : 0;
  const chargesGstRate = chargesTaxed ? topRate : 0;
  const calc = (ls: LineDraft[]) => calcBill(ls, { applyGst, isIgst, chargesPaise, chargesGstRate, roundOff });
  const totals = useMemo(
    () => calcBill(lines, { applyGst, isIgst, chargesPaise, chargesGstRate, roundOff }),
    [lines, applyGst, isIgst, chargesPaise, chargesGstRate, roundOff],
  );

  /** Money taken now, and how much of the advance goes on a bill of this total. */
  const split = (total: number) => {
    const open = Math.max(0, total - settled);
    const usable = useAdvance ? advance : 0;
    if (!isBill) return { now: 0, fromAdvance: 0, left: 0 };
    const now = when === 'full' ? Math.max(0, open - usable) : when === 'part' ? (toPaise(partText) ?? 0) : 0;
    const fromAdvance = Math.min(usable, Math.max(0, open - now));
    return { now, fromAdvance, left: open - now - fromAdvance };
  };
  const pay = split(totals.totalPaise);

  // ---------- leaving with unsaved work ----------
  const snapshot = JSON.stringify([
    party?.id ?? party,
    lines.map(({ key: _key, ...l }) => l),
    editId ? [invoiceNo, invoiceDate, dueDate, chargesLabel, chargesText, chargesTaxed, roundOff, when, partText, mode, poNo, vehicleNo, notes] : null,
  ]);
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    if (sourceReady && baseline.current === null) baseline.current = snapshot;
  }, [sourceReady, snapshot]);
  const dirty = sourceReady && baseline.current !== null && snapshot !== baseline.current && (!!editId || lines.length > 0);
  const allowLeave = useDiscardGuard(dirty);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of lines) if (l.itemId) c[l.itemId] = (c[l.itemId] ?? 0) + l.qty;
    return c;
  }, [lines]);

  const removeOne = (item: Item) => {
    setLines((ls) =>
      ls
        .map((l) => (l.itemId === item.id ? { ...l, qty: Math.max(0, roundQty(l.qty - 1)) } : l))
        .filter((l) => l.itemId !== item.id || l.qty > 0),
    );
  };

  // Exact qty typed in the item picker (decimals allowed, e.g. 1.24 KG).
  const setItemQty = (item: Item, qty: number) =>
    setLines((ls) => ls.map((l) => (l.itemId === item.id ? { ...l, qty: Math.max(0, roundQty(qty)) } : l)));

  // Lines left at 0 while typing go away when the picker closes.
  const closeItems = () => {
    setItemsOpen(false);
    setLines((ls) => (ls.some((l) => l.qty <= 0) ? ls.filter((l) => l.qty > 0) : ls));
  };

  const discountAll = (v: string) => {
    setAllDisc(v);
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    const pct = Math.min(Math.max(n, 0), 100);
    setLines((ls) => ls.map((l) => ({ ...l, discountType: 'pct', discountValue: pct })));
  };

  const onSave = async () => {
    if (party === undefined) return setError(t('errNoParty'));
    const valid = lines.filter((l) => l.qty > 0);
    if (valid.length === 0) return setError(t('errNoItems'));
    if (!business || !businessId || !sourceReady) return;
    const finalTotals = calc(valid);
    const money = split(finalTotals.totalPaise);
    if (money.left < 0) return setError(t('errReceived'));
    setError(null);
    setSaving(true);
    try {
      const draft = {
        docType,
        invoiceDate,
        dueDate,
        partyId: party?.id ?? null,
        partyName: party?.name ?? t('cashSale'),
        partyPhone: party?.phone ?? null,
        partyGstin: party?.gstin ?? null,
        partyStateCode: party?.state_code ?? null,
        billingAddress: party?.billing_address ?? null,
        shippingAddress: party ? (party.same_shipping ? party.billing_address : party.shipping_address) : null,
        placeOfSupply,
        isIgst,
        chargesLabel: chargesLabel.trim() || null,
        roundOff,
        poNo: poNo.trim() || null,
        vehicleNo: vehicleNo.trim() || null,
        notes: notes.trim() || null,
        receivedPaise: money.now,
        paymentMode: mode,
      };
      const common = { businessId, draft, lines: valid, totals: finalTotals };
      const savedId =
        docType === 'quotation'
          ? await saveQuotation(db, { ...common, quotationId: editId })
          : docType === 'delivery_challan'
            ? await saveChallan(db, { ...common, challanId: editId })
            : docType === 'proforma'
              ? await saveProforma(db, { ...common, proformaId: editId })
              : await saveInvoice(db, {
            ...common,
            invoiceId: editId,
            prefix: business.invoice_prefix,
            // An untouched preview is only a preview: let the save pick the
            // number, so two forms open at once can never clash.
            invoiceNo: editId || numberTouched.current ? invoiceNo.trim() || null : null,
            useAdvance,
          });
      allowLeave();
      if (editId) router.back();
      else router.replace({ pathname: '/bill/saved', params: { id: savedId } });
    } catch (e) {
      if ((e as Error)?.message === CHALLAN_HAS_BILL) setError(t('v3_challanHasBill'));
      else if ((e as Error)?.message === DUPLICATE_INVOICE_NO) {
        setShowNumber(true);
        setError(t('errDuplicateBillNo'));
      } else setError(`${t('somethingWrong')} (${String((e as Error)?.message ?? e)})`);
    } finally {
      setSaving(false);
    }
  };

  const openNew = (path: '/party/new' | '/item/new') => {
    expectNew(path === '/party/new' ? 'party' : 'item');
    setPartyOpen(false);
    setItemsOpen(false);
    router.push(path);
  };

  // Paywall: only when creating a new bill, never while editing.
  // Fail-open: block only when the membership state is known to be exhausted.
  if (!kind && !editId && !mem.loading && !mem.canCreateBill) {
    return <PaywallSheet visible={true} onClose={() => router.back()} />;
  }

  const taxTotal = totals.cgstPaise + totals.sgstPaise + totals.igstPaise;
  const partySub = party
    ? [
        applyGst ? `${stateName(placeOfSupply)}, ${isIgst ? 'IGST' : 'CGST + SGST'}` : party.phone,
        party.balance_paise > 0 && !editId ? t('v3_oldBalance').replace('{amount}', formatPaise(party.balance_paise)) : null,
      ]
        .filter(Boolean)
        .join('. ')
    : null;
  const payNote =
    when === 'full'
      ? t('v3_payFullNote').replace('{amount}', formatPaise(pay.now))
      : pay.left < 0
        ? t('errReceived')
        : when === 'part'
          ? t('v3_payPartNote').replace('{amount}', formatPaise(pay.left))
          : pay.left > 0 && party
            ? t('v3_payLaterNote').replace('{amount}', formatPaise(pay.left))
            : null;
  const quick = parties.slice(0, recentParties || 5);

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <FormHeader
        title={t(titles[docType][editId ? 1 : 0])}
      />
      <Screen
        edges={['bottom']}
        error={error}
        footer={
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <Money paise={totals.totalPaise} style={styles.footerTotal} numberOfLines={1} adjustsFontSizeToFit />
              <Text style={styles.footerSub} numberOfLines={1}>
                {taxTotal > 0 ? t('v3_includesGst').replace('{amount}', formatPaise(taxTotal)) : t('totalAmount')}
              </Text>
            </View>
            <View style={styles.flex}>
              <Button label={t(titles[docType][2])} onPress={onSave} loading={saving} />
            </View>
          </View>
        }
      >
        {/* Number and date: right for most bills, so one line with "Change" */}
        <Card>
          <View style={styles.head}>
            <View style={styles.flex}>
              <Text style={styles.no} numberOfLines={1}>
                {invoiceNo || '…'}
              </Text>
              <Text style={styles.sub}>{formatDate(invoiceDate)}</Text>
            </View>
            <SmallButton label={showNumber ? t('done') : t('v3_change')} onPress={() => setShowNumber((s) => !s)} />
          </View>
          {showNumber ? (
            <>
              {!isBill ? null : (
                <Field
                  label={t('billNo')}
                  value={invoiceNo}
                  onChangeText={(v) => {
                    setInvoiceNo(v);
                    numberTouched.current = true;
                  }}
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
              )}
              <DateField label={t('billDate')} value={invoiceDate} onChange={(d) => d && setInvoiceDate(d)} />
            </>
          ) : null}
          {business && !applyGst ? <Text style={styles.warn}>{t(isChallan ? 'ch_noGstNote' : 'noGstNote')}</Text> : null}
        </Card>

        {/* Customer */}
        <Card>
          {party === undefined ? (
            <>
              <Button label={t('v3_chooseCustomer')} icon="person-add-outline" variant="outline" onPress={() => setPartyOpen(true)} />
              {quick.length ? (
                <>
                  <Text style={styles.label}>{t('v3_recentCustomers')}</Text>
                  <View style={styles.chips}>
                    {quick.map((p) => (
                      <Pressable key={p.id} onPress={() => pickParty(p)} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
                        <Text style={styles.chipText} numberOfLines={1}>
                          {p.name}
                        </Text>
                      </Pressable>
                    ))}
                    <Pressable onPress={() => pickParty(null)} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
                      <Text style={styles.chipText}>{t('cashSale')}</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}
            </>
          ) : (
            <View style={styles.head}>
              <View style={styles.flex}>
                <Text style={styles.party} numberOfLines={2}>
                  {party ? party.name : t('cashSale')}
                </Text>
                {partySub ? <Text style={styles.sub}>{partySub}</Text> : null}
              </View>
              <SmallButton label={t('v3_change')} onPress={() => setPartyOpen(true)} />
            </View>
          )}
        </Card>

        {/* Items */}
        <Card style={lines.length ? styles.itemsCard : undefined}>
          {lines.map((l, i) => (
            <BillLineCard
              key={l.key}
              line={l}
              result={totals.lines[i]}
              applyGst={applyGst}
              onChange={(patch) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, ...patch } : x)))}
              onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            />
          ))}
          <Button label={t('v3_addItem')} icon="add" variant="outline" onPress={() => setItemsOpen(true)} />
        </Card>

        {/* Payment — only a real bill takes money */}
        {lines.length > 0 && isBill ? (
          <Card>
            <PaymentChoice
              title={t('v3_payReceived')}
              when={when}
              onWhen={setWhen}
              amountText={partText}
              onAmount={setPartText}
              mode={mode}
              onMode={setMode}
              note={payNote}
            />
            {advance > 0 ? (
              <View style={styles.advance}>
                <View style={styles.flex}>
                  <Text style={styles.advanceTitle}>{t('v3_useAdvance').replace('{amount}', formatPaise(advance))}</Text>
                  {pay.fromAdvance > 0 ? (
                    <Text style={styles.sub}>{t('v3_advanceUsedNote').replace('{amount}', formatPaise(pay.fromAdvance))}</Text>
                  ) : null}
                </View>
                <Toggle value={useAdvance} onChange={setUseAdvance} />
              </View>
            ) : null}
          </Card>
        ) : null}

        {/* Everything a normal bill does not need */}
        <Card>
          <Pressable
            style={styles.extrasHead}
            onPress={() => setShowExtras((s) => !s)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showExtras }}
          >
            <Text style={styles.extrasText}>{t('v3_moreOptions')}</Text>
            <Ionicons name={showExtras ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
          </Pressable>
          <Accordion open={showExtras} style={styles.extras}>
              {!isBill && docType !== 'proforma' ? null : (
                <>
                  <Text style={styles.label}>{t('dueDate')}</Text>
                  <Chips
                    options={[
                      { value: '', label: t('v3_noDueDate') },
                      ...[7, 15, 30].map((n) => ({
                        value: addDays(invoiceDate, n),
                        label: t('v3_days').replace('{n}', String(n)),
                      })),
                    ]}
                    value={dueDate ?? ''}
                    onChange={(v) => setDueDate(v || null)}
                  />
                  <DateField label={t('v3_pickDate')} value={dueDate} onChange={setDueDate} placeholder="—" clearable />
                </>
              )}
              {lines.length > 0 ? (
                <Field label={t('v3_discountAll')} value={allDisc} onChangeText={discountAll} placeholder="0" keyboardType="decimal-pad" />
              ) : null}
              <View style={styles.row}>
                <View style={{ flex: 1.5 }}>
                  <Field label={t('v3_chargesName')} value={chargesLabel} onChangeText={setChargesLabel} placeholder={t('chargesLabelPlaceholder')} />
                </View>
                <View style={styles.flex}>
                  <Field label={`${t('v3_chargesAmount')} (₹)`} value={chargesText} onChangeText={setChargesText} placeholder="0" keyboardType="decimal-pad" />
                </View>
              </View>
              {chargesPaise > 0 && topRate > 0 ? (
                <View style={styles.switchRow}>
                  <View style={styles.flex}>
                    <Text style={styles.switchText}>{t('v3_gstOnCharges').replace('{rate}', String(topRate))}</Text>
                    <Text style={styles.sub}>{t('v3_gstOnChargesHint')}</Text>
                  </View>
                  <Toggle value={chargesTaxed} onChange={setChargesTaxed} />
                </View>
              ) : null}
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Field
                    label={t('vehicleNo')}
                    value={vehicleNo}
                    onChangeText={(v) => setVehicleNo(v.toUpperCase())}
                    autoCapitalize="characters"
                  />
                </View>
                <View style={styles.flex}>
                  <Field label={t('poNo')} value={poNo} onChangeText={setPoNo} />
                </View>
              </View>
              <Field
                label={t('notes')}
                placeholder={t('notesPlaceholder')}
                value={notes}
                onChangeText={setNotes}
                multiline
                style={{ minHeight: 60, textAlignVertical: 'top' }}
              />
              <View style={styles.switchRow}>
                <Text style={[styles.flex, styles.switchText]}>{t('roundOff')}</Text>
                <Toggle value={roundOff} onChange={setRoundOff} />
              </View>
          </Accordion>
        </Card>

        {/* How the total is made */}
        {lines.length > 0 ? (
          <Card style={{ gap: 8 }}>
            <SumRow label={t('taxableAmount')} value={formatPaise(totals.taxablePaise)} />
            {totals.discountPaise > 0 ? <SumRow label={t('discount')} value={`− ${formatPaise(totals.discountPaise)}`} /> : null}
            {chargesPaise > 0 ? <SumRow label={chargesLabel.trim() || t('extraCharges')} value={formatPaise(totals.chargesPaise)} /> : null}
            {totals.cgstPaise > 0 ? <SumRow label="CGST" value={formatPaise(totals.cgstPaise)} /> : null}
            {totals.sgstPaise > 0 ? <SumRow label="SGST" value={formatPaise(totals.sgstPaise)} /> : null}
            {totals.igstPaise > 0 ? <SumRow label="IGST" value={formatPaise(totals.igstPaise)} /> : null}
            {totals.roundOffPaise !== 0 ? (
              <SumRow label={t('roundOff')} value={`${totals.roundOffPaise > 0 ? '+' : '−'} ${formatPaise(Math.abs(totals.roundOffPaise))}`} />
            ) : null}
            <Text style={styles.sub}>{amountInWords(totals.totalPaise)}</Text>
          </Card>
        ) : null}
      </Screen>

      <PartyPicker
        visible={partyOpen}
        parties={parties}
        recent={recentParties}
        onClose={() => setPartyOpen(false)}
        onPick={pickParty}
        onAddNew={() => openNew('/party/new')}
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
    </View>
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
      <Text style={styles.smallText}>{label}</Text>
    </Pressable>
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
  no: { fontSize: text.md, lineHeight: 19, fontWeight: '700', color: colors.text, ...tabular },
  party: { fontSize: text.lg, lineHeight: 20, fontWeight: '700', color: colors.text },
  sub: { fontSize: text.xs, lineHeight: 19, color: colors.muted },
  label: { fontSize: text.xs, fontWeight: '500', color: colors.muted },
  warn: { fontSize: text.xs, lineHeight: 18, color: '#7A3E06', backgroundColor: '#FEF3DC', padding: 10, borderRadius: radius.sm },
  small: { height: 40, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  smallText: { fontSize: text.sm, fontWeight: '700', color: colors.primary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, maxWidth: '100%', paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: colors.background, justifyContent: 'center' },
  chipText: { fontSize: text.md, fontWeight: '500', color: colors.text },
  itemsCard: { paddingTop: 4 },
  advance: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#E4F4E9', borderRadius: radius.md, padding: 12 },
  advanceTitle: { fontSize: text.md, lineHeight: 19, fontWeight: '500', color: '#0E5B2B' },
  extras: { gap: 12 },
  extrasHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  extrasText: { flex: 1, fontSize: text.md, lineHeight: 19, fontWeight: '700', color: colors.primary },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  switchText: { fontSize: text.md, lineHeight: 19, fontWeight: '500', color: colors.text },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  sumLabel: { flexShrink: 1, fontSize: text.sm, lineHeight: 20, color: colors.muted },
  sumValue: { fontSize: text.sm, lineHeight: 20, color: colors.text, ...tabular },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  footerTotal: { fontSize: text.xxl, lineHeight: 24, fontWeight: '700', color: colors.text, ...tabular },
  footerSub: { fontSize: text.xs, lineHeight: 18, color: colors.muted },
});
