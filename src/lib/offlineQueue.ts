import type { SupabaseClient } from '@supabase/supabase-js';
import type { Account, Category, NoteSuggestion, Tag } from '@/lib/types';

const META_CACHE_KEY = 'budgetflow_meta_cache_v1';
const OFFLINE_QUEUE_KEY = 'budgetflow_offline_queue_v1';

export const OFFLINE_QUEUE_EVENT = 'budgetflow:offline-queue-changed';

export interface CachedAddMeta {
  householdId: string;
  userId: string | null;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
  suggestions: NoteSuggestion[];
  updatedAt: string;
}

export interface OfflineTxItem {
  client_tx_id: string;
  household_id: string;
  occurred_at: string;
  type: 'expense' | 'income' | 'transfer';
  amount_eur: number;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  note: string | null;
  is_refund: boolean;
  split_group_id: string | null;
  created_by: string | null;
}

export interface OfflineQueuedEntry {
  id: string;
  createdAt: string;
  items: OfflineTxItem[];
  tagIds: string[];
}

export interface OfflineSyncResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function notifyQueueChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_EVENT));
  }
}

export function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function saveMetaCache(meta: Omit<CachedAddMeta, 'updatedAt'>): void {
  if (!isBrowser()) return;
  try {
    const payload: CachedAddMeta = {
      ...meta,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(META_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Игнорираме quota грешки в localStorage
  }
}

export function loadMetaCache(): CachedAddMeta | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(META_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAddMeta;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      householdId: parsed.householdId ?? '',
      userId: parsed.userId ?? null,
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      updatedAt: parsed.updatedAt ?? '',
    };
  } catch {
    return null;
  }
}

export function getOfflineQueue(): OfflineQueuedEntry[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueuedEntry[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(entries: OfflineQueuedEntry[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(entries));
  } catch {
    // Игнорираме quota грешки
  }
  notifyQueueChanged();
}

export function enqueueOfflineEntry(entry: Omit<OfflineQueuedEntry, 'id' | 'createdAt'>): OfflineQueuedEntry {
  const fullEntry: OfflineQueuedEntry = {
    id: generateClientUuid(),
    createdAt: new Date().toISOString(),
    items: entry.items.map((item) => ({
      ...item,
      client_tx_id: item.client_tx_id || generateClientUuid(),
    })),
    tagIds: entry.tagIds ?? [],
  };

  const current = getOfflineQueue();
  saveOfflineQueue([...current, fullEntry]);
  return fullEntry;
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('offline')
  );
}

/**
 * Синхронизира всички чакащи офлайн записи към Supabase (вкл. Split групи и тагове).
 * Използва client_tx_id за idempotency (уникален индекс idx_tx_client_id).
 */
export async function syncOfflineQueue(supabase: SupabaseClient): Promise<OfflineSyncResult> {
  const queue = getOfflineQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, failedCount: 0, remainingCount: 0 };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, failedCount: 0, remainingCount: queue.length };
  }

  let syncedCount = 0;
  let failedCount = 0;
  const remaining: OfflineQueuedEntry[] = [];

  for (const entry of queue) {
    try {
      const clientIds = entry.items.map((i) => i.client_tx_id);

      // 1. Проверяваме кои редове вече са записани (при повторен опит след прекъсване)
      const { data: existingRows, error: checkErr } = await supabase
        .from('transactions')
        .select('id, client_tx_id')
        .in('client_tx_id', clientIds);

      if (checkErr) {
        failedCount++;
        remaining.push(entry);
        continue;
      }

      const existingMap = new Map<string, string>();
      for (const row of (existingRows ?? []) as Array<{ id: string; client_tx_id: string }>) {
        existingMap.set(row.client_tx_id, row.id);
      }

      const toInsert = entry.items.filter((i) => !existingMap.has(i.client_tx_id));
      const allTxIds: string[] = Array.from(existingMap.values());

      if (toInsert.length > 0) {
        const { data: inserted, error: insertErr } = await supabase
          .from('transactions')
          .insert(toInsert)
          .select('id, client_tx_id');

        if (insertErr) {
          // Ако междувременно друг таб е качил същия client_tx_id (23505), проверяваме отново
          if (insertErr.code === '23505') {
            const { data: refetchRows, error: refetchErr } = await supabase
              .from('transactions')
              .select('id, client_tx_id')
              .in('client_tx_id', clientIds);
            if (refetchErr || !refetchRows || refetchRows.length < clientIds.length) {
              failedCount++;
              remaining.push(entry);
              continue;
            }
            allTxIds.length = 0;
            for (const r of refetchRows as Array<{ id: string }>) {
              allTxIds.push(r.id);
            }
          } else {
            failedCount++;
            remaining.push(entry);
            continue;
          }
        } else if (inserted) {
          for (const r of inserted as Array<{ id: string }>) {
            allTxIds.push(r.id);
          }
        }
      }

      // 2. Свързваме таговете (без дублиране при повторен опит)
      if (entry.tagIds.length > 0 && allTxIds.length > 0) {
        const { data: existingLinks } = await supabase
          .from('transaction_tags')
          .select('transaction_id, tag_id')
          .in('transaction_id', allTxIds);

        const existingLinkSet = new Set(
          ((existingLinks ?? []) as Array<{ transaction_id: string; tag_id: string }>).map(
            (l) => `${l.transaction_id}:${l.tag_id}`
          )
        );

        const missingLinks = allTxIds.flatMap((txId) =>
          entry.tagIds
            .filter((tagId) => !existingLinkSet.has(`${txId}:${tagId}`))
            .map((tag_id) => ({ transaction_id: txId, tag_id }))
        );

        if (missingLinks.length > 0) {
          await supabase.from('transaction_tags').insert(missingLinks);
        }
      }

      syncedCount++;
    } catch {
      failedCount++;
      remaining.push(entry);
    }
  }

  saveOfflineQueue(remaining);
  return {
    syncedCount,
    failedCount,
    remainingCount: remaining.length,
  };
}
