// Parties and items for the bill-type forms: reloads when the screen comes
// back into view, puts recently used ones first, and hands over the one the
// user just added with "New party" / "New item" so it need not be picked again.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { Item, listItems, recentItemIds } from '../db/items';
import { listParties, PartyWithBalance, recentPartyIds } from '../db/parties';

function recentFirst<T extends { id: string }>(rows: T[], ids: string[]): { rows: T[]; recent: number } {
  // On a short list the plain A–Z order is easier to scan.
  if (rows.length <= 6) return { rows, recent: 0 };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const top = ids.map((id) => byId.get(id)).filter((r): r is T => !!r);
  const set = new Set(top.map((r) => r.id));
  return { rows: [...top, ...rows.filter((r) => !set.has(r.id))], recent: top.length };
}

export function usePickerData(on: { party?: (p: PartyWithBalance) => void; item?: (i: Item) => void }) {
  const db = useSQLiteContext();
  const { businessId } = useApp();
  const [parties, setParties] = useState<PartyWithBalance[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [recentParties, setRecentParties] = useState(0);
  const [recentItems, setRecentItems] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const known = useRef<{ parties: Set<string>; items: Set<string> } | null>(null);
  const awaiting = useRef<'party' | 'item' | null>(null);
  const handlers = useRef(on);
  handlers.current = on;

  useFocusEffect(
    useCallback(() => {
      if (!businessId) return;
      let alive = true;
      (async () => {
        const [ps, is, rp, ri] = await Promise.all([
          listParties(db, businessId),
          listItems(db, businessId),
          recentPartyIds(db, businessId),
          recentItemIds(db, businessId),
        ]);
        if (!alive) return;
        const p = recentFirst(ps, rp);
        const i = recentFirst(is, ri);
        setParties(p.rows);
        setRecentParties(p.recent);
        setItems(i.rows);
        setRecentItems(i.recent);
        setLoaded(true);
        const before = known.current;
        known.current = { parties: new Set(ps.map((x) => x.id)), items: new Set(is.map((x) => x.id)) };
        if (before && awaiting.current === 'party') {
          const added = ps.find((x) => !before.parties.has(x.id));
          if (added) handlers.current.party?.(added);
        } else if (before && awaiting.current === 'item') {
          const added = is.find((x) => !before.items.has(x.id));
          if (added) handlers.current.item?.(added);
        }
        awaiting.current = null;
      })();
      return () => {
        alive = false;
      };
    }, [db, businessId]),
  );

  /** Call just before opening /party/new or /item/new. */
  const expectNew = (kind: 'party' | 'item') => {
    awaiting.current = kind;
  };

  return { parties, items, recentParties, recentItems, loaded, expectNew };
}
