import type { SQLiteDatabase } from 'expo-sqlite';
import { LIST_COLS, BillListItem } from './invoices';
import { Item } from './items';
import { BALANCE_SQL, PartyWithBalance } from './parties';

export type SearchResult = { parties: PartyWithBalance[]; bills: BillListItem[]; items: Item[] };

/** Parties, bills of every kind and items that match the text (name, phone, GSTIN, number, HSN). */
export async function searchEverything(
  db: SQLiteDatabase,
  businessId: string,
  query: string,
  limit = 8,
): Promise<SearchResult> {
  const q = query.trim();
  if (!q) return { parties: [], bills: [], items: [] };
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const [parties, bills, items] = await Promise.all([
    db.getAllAsync<PartyWithBalance>(
      `SELECT p.*, (${BALANCE_SQL}) AS balance_paise FROM parties p
       WHERE p.business_id = ? AND p.deleted_at IS NULL
         AND (p.name LIKE ? ESCAPE '\\' OR p.phone LIKE ? ESCAPE '\\' OR p.gstin LIKE ? ESCAPE '\\')
       ORDER BY p.name COLLATE NOCASE LIMIT ?`,
      businessId,
      like,
      like,
      like,
      limit,
    ),
    db.getAllAsync<BillListItem>(
      `SELECT ${LIST_COLS}, due_date FROM invoices
       WHERE business_id = ? AND deleted_at IS NULL
         AND (invoice_no LIKE ? ESCAPE '\\' OR party_name LIKE ? ESCAPE '\\' OR party_phone LIKE ? ESCAPE '\\'
              OR vehicle_no LIKE ? ESCAPE '\\' OR po_no LIKE ? ESCAPE '\\')
       ORDER BY invoice_date DESC, created_at DESC LIMIT ?`,
      businessId,
      like,
      like,
      like,
      like,
      like,
      limit * 2,
    ),
    db.getAllAsync<Item>(
      `SELECT * FROM items WHERE business_id = ? AND deleted_at IS NULL
         AND (name LIKE ? ESCAPE '\\' OR hsn LIKE ? ESCAPE '\\')
       ORDER BY name COLLATE NOCASE LIMIT ?`,
      businessId,
      like,
      like,
      limit,
    ),
  ]);
  return { parties, bills, items };
}
