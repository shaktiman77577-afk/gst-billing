// The account's plan for the screens: what is unlocked and how many free bills are left.
// The rules are in lib/plans.ts, the data in lib/membership.ts.
//
// While the plan is unknown (first start without internet) nothing is locked.
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppAlert } from '../components/AppDialog';
import { useApp } from '../context/AppContext';
import { getPlanState, loadPlan, subscribePlan } from '../lib/membership';
import { canCreateBill, countBillsMade, hasYearly, monthStartISO, planStatus } from '../lib/plans';

export function useMembership() {
  const db = useSQLiteContext();
  const { userId, t } = useApp();
  const { config, member, userId: loadedFor } = useSyncExternalStore(subscribePlan, getPlanState);
  const [billsUsed, setBillsUsed] = useState(0);
  const [loading, setLoading] = useState(true);

  const now = Date.now();
  const mine = loadedFor === userId ? member : null;
  const status = planStatus(config, mine, now);

  const count = useCallback(async () => {
    try {
      const n = await countBillsMade(db, monthStartISO(new Date()));
      setBillsUsed(n);
      return n;
    } catch {
      return 0; // counting must never stop someone from billing
    }
  }, [db]);

  useEffect(() => {
    let alive = true;
    void count().then(() => {
      if (alive) setLoading(false);
    });
    void loadPlan(userId);
    return () => {
      alive = false;
    };
  }, [count, userId]);

  const refresh = useCallback(async () => {
    await Promise.all([loadPlan(userId, true), count()]);
  }, [count, userId]);

  /** For "make a bill" buttons outside the bill form. Shows the message itself when the limit is reached. */
  const allowNewBill = async (): Promise<boolean> => {
    if (canCreateBill(config, status, await count())) return true;
    AppAlert.alert(t('mem_pwTitle').replace('{limit}', String(config.free_bills_per_month)), t('mem_pwBody'), [
      { text: t('mem_pwLater'), style: 'cancel' },
      { text: t('mem_pwUpgrade'), onPress: () => router.push('/settings/membership') },
    ]);
    return false;
  };

  return {
    /** Payments are switched on: show plans and locks. */
    paymentsOn: config.payments_enabled,
    config,
    status,
    /** Premium designs and bills without our footer. */
    isPro: status !== 'free',
    /** Restoring deleted bills. */
    isYearly: hasYearly(config, mine, now),
    member: mine,
    billsUsed,
    billsLimit: config.free_bills_per_month,
    canCreateBill: canCreateBill(config, status, billsUsed),
    loading,
    refresh,
    allowNewBill,
  };
}
