import type { SupabaseClient } from '@supabase/supabase-js';

export interface DuplicateCandidate {
  id: string;
  occurred_at: string;
  type: string;
  amount_eur: number;
  account_id: string;
  category_id: string | null;
  note: string | null;
}

export interface ExternalHashCheckResult {
  exists: boolean;
  source?: 'transactions' | 'pending_transactions';
  id?: string;
}

export interface FuzzyDuplicateParams {
  householdId: string;
  accountId?: string | null;
  type: 'expense' | 'income' | 'transfer';
  amountEur: number;
  occurredAt: string | Date;
}

const AMOUNT_TOLERANCE_EUR = 0.02;
const TIME_WINDOW_MS = 48 * 60 * 60 * 1000; // ±2 дни (±48 часа)

/**
 * Точна проверка по external_hash в transactions и pending_transactions.
 */
export async function findDuplicateByExternalHash(
  supabase: SupabaseClient,
  householdId: string,
  externalHash: string
): Promise<ExternalHashCheckResult> {
  const cleanHash = externalHash.trim();
  if (!cleanHash) return { exists: false };

  const [txRes, pendingRes] = await Promise.all([
    supabase
      .from('transactions')
      .select('id')
      .eq('household_id', householdId)
      .eq('external_hash', cleanHash)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('pending_transactions')
      .select('id')
      .eq('household_id', householdId)
      .eq('external_hash', cleanHash)
      .limit(1)
      .maybeSingle(),
  ]);

  if (txRes.data?.id) {
    return { exists: true, source: 'transactions', id: txRes.data.id };
  }
  if (pendingRes.data?.id) {
    return { exists: true, source: 'pending_transactions', id: pendingRes.data.id };
  }
  return { exists: false };
}

/**
 * Fuzzy проверка в transactions:
 * същото домакинство, същият account_id (ако е подаден), същият type,
 * сума в рамките на ±0.02 EUR и occurred_at в прозорец ±2 дни (±48 часа).
 */
export async function findFuzzyDuplicate(
  supabase: SupabaseClient,
  params: FuzzyDuplicateParams
): Promise<DuplicateCandidate | null> {
  const { householdId, accountId, type, amountEur, occurredAt } = params;

  if (!householdId || !Number.isFinite(amountEur)) return null;

  const baseDate = occurredAt instanceof Date ? occurredAt : new Date(occurredAt);
  const baseMs = baseDate.getTime();
  if (Number.isNaN(baseMs)) return null;

  const minDateIso = new Date(baseMs - TIME_WINDOW_MS).toISOString();
  const maxDateIso = new Date(baseMs + TIME_WINDOW_MS).toISOString();

  // Малък буфер за плаваща запетая при SQL филтъра, след което филтрираме точно ±0.02 EUR
  const minAmt = Math.round((amountEur - AMOUNT_TOLERANCE_EUR - 0.001) * 1000) / 1000;
  const maxAmt = Math.round((amountEur + AMOUNT_TOLERANCE_EUR + 0.001) * 1000) / 1000;

  let query = supabase
    .from('transactions')
    .select('id, occurred_at, type, amount_eur, account_id, category_id, note')
    .eq('household_id', householdId)
    .eq('type', type)
    .gte('amount_eur', minAmt)
    .lte('amount_eur', maxAmt)
    .gte('occurred_at', minDateIso)
    .lte('occurred_at', maxDateIso)
    .limit(20);

  if (accountId) {
    query = query.eq('account_id', accountId);
  }

  const { data, error } = await query;
  if (error || !data || data.length === 0) return null;

  const candidates = (data as DuplicateCandidate[]).filter((row) => {
    const diffAmt = Math.abs(Number(row.amount_eur) - amountEur);
    const diffMs = Math.abs(new Date(row.occurred_at).getTime() - baseMs);
    return diffAmt <= AMOUNT_TOLERANCE_EUR + 1e-6 && diffMs <= TIME_WINDOW_MS;
  });

  if (candidates.length === 0) return null;

  // Връщаме най-близкото съвпадение по сума и време
  candidates.sort((a, b) => {
    const amtA = Math.abs(Number(a.amount_eur) - amountEur);
    const amtB = Math.abs(Number(b.amount_eur) - amountEur);
    if (Math.abs(amtA - amtB) > 1e-6) return amtA - amtB;
    const timeA = Math.abs(new Date(a.occurred_at).getTime() - baseMs);
    const timeB = Math.abs(new Date(b.occurred_at).getTime() - baseMs);
    return timeA - timeB;
  });

  return candidates[0];
}
