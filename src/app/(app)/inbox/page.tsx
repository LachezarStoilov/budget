'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Inbox,
  Check,
  X,
  AlertTriangle,
  Link2,
  Mail,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Tag as TagIcon,
  Calendar,
  CreditCard,
  CheckCircle2,
  Clock,
  Plus,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, CashflowPlan, Category, PendingTransaction, Tag, fmtEur } from '@/lib/types';
import { getAutoTagIdsForDate } from '@/lib/autoTag';
import PushNotificationToggle from '@/components/PushNotificationToggle';

interface DuplicateTxInfo {
  id: string;
  occurred_at: string;
  amount_eur: number;
  note: string | null;
  account_id: string;
  type: string;
}

interface DraftFields {
  type: 'expense' | 'income';
  amount: string;
  merchant: string;
  accountId: string;
  categoryId: string;
  occurredAt: string;
  tagIds: string[];
  linkPlan: boolean;
}

function toLocalDateTimeInput(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatDateTimeBg(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('bg-BG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export default function InboxPage() {
  const supabase = useMemo(() => createClient(), []);

  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [items, setItems] = useState<PendingTransaction[]>([]);
  const [historyItems, setHistoryItems] = useState<PendingTransaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [dupTxMap, setDupTxMap] = useState<Record<string, DuplicateTxInfo>>({});
  const [planMap, setPlanMap] = useState<Record<string, CashflowPlan>>({});

  const [drafts, setDrafts] = useState<Record<string, DraftFields>>({});
  const [expandedEmailIds, setExpandedEmailIds] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);

      try {
        const [pendRes, histRes, accRes, catRes, tagRes] = await Promise.all([
          supabase
            .from('pending_transactions')
            .select('*')
            .eq('status', 'pending')
            .order('occurred_at', { ascending: false })
            .limit(200),
          supabase
            .from('pending_transactions')
            .select('*')
            .in('status', ['approved', 'rejected'])
            .order('created_at', { ascending: false })
            .limit(30),
          supabase.from('accounts').select('*').eq('is_archived', false).order('sort_order'),
          supabase.from('categories').select('*').eq('is_archived', false).order('sort_order'),
          supabase.from('tags').select('*').eq('is_active', true).order('name'),
        ]);

        const pendingList = (pendRes.data ?? []) as PendingTransaction[];
        const histList = (histRes.data ?? []) as PendingTransaction[];
        const accList = (accRes.data ?? []) as Account[];
        const catList = (catRes.data ?? []) as Category[];
        const tagList = (tagRes.data ?? []) as Tag[];

        setItems(pendingList);
        setHistoryItems(histList);
        setAccounts(accList);
        setCategories(catList);
        setTags(tagList);

        // Инициализираме локалните полета за редакция на всеки чакащ запис
        const nextDrafts: Record<string, DraftFields> = {};
        const defaultAccId = accList[0]?.id ?? '';
        for (const p of pendingList) {
          nextDrafts[p.id] = {
            type: p.type === 'income' ? 'income' : 'expense',
            amount: Number(p.amount_eur).toFixed(2),
            merchant: p.merchant ?? p.raw_subject ?? '',
            accountId: p.account_id ?? defaultAccId,
            categoryId: p.suggested_category_id ?? '',
            occurredAt: toLocalDateTimeInput(p.occurred_at),
            tagIds: p.type === 'income' ? [] : getAutoTagIdsForDate(tagList, p.occurred_at),
            linkPlan: Boolean(p.matched_plan_id),
          };
        }
        setDrafts(nextDrafts);

        // Зареждаме оригиналните транзакции при вероятен дубликат
        const dupIds = Array.from(
          new Set(pendingList.map((p) => p.duplicate_of_tx_id).filter((id): id is string => Boolean(id)))
        );
        if (dupIds.length > 0) {
          const { data: dupRows } = await supabase
            .from('transactions')
            .select('id, occurred_at, amount_eur, note, account_id, type')
            .in('id', dupIds);
          const map: Record<string, DuplicateTxInfo> = {};
          for (const row of (dupRows ?? []) as DuplicateTxInfo[]) {
            map[row.id] = row;
          }
          setDupTxMap(map);
        } else {
          setDupTxMap({});
        }

        // Зареждаме съвпадащите Cash Flow планове
        const planIds = Array.from(
          new Set(pendingList.map((p) => p.matched_plan_id).filter((id): id is string => Boolean(id)))
        );
        if (planIds.length > 0) {
          const { data: planRows } = await supabase
            .from('cashflow_plans')
            .select('*')
            .in('id', planIds);
          const pMap: Record<string, CashflowPlan> = {};
          for (const row of (planRows ?? []) as CashflowPlan[]) {
            pMap[row.id] = row;
          }
          setPlanMap(pMap);
        } else {
          setPlanMap({});
        }
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Грешка при зареждане на входящата опашка.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [supabase]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const categoryOptionsByType = useMemo(() => {
    const build = (type: 'expense' | 'income') => {
      const parents = categories.filter((c) => !c.parent_id && c.type === type);
      const list: { id: string; label: string }[] = [];
      for (const p of parents) {
        const children = categories.filter((c) => c.parent_id === p.id);
        if (children.length === 0) {
          list.push({ id: p.id, label: `${p.icon} ${p.name}` });
        } else {
          for (const ch of children) {
            list.push({ id: ch.id, label: `${p.icon} ${p.name} → ${ch.name}` });
          }
        }
      }
      return list;
    };
    return {
      expense: build('expense'),
      income: build('income'),
    };
  }, [categories]);

  function updateDraft(id: string, patch: Partial<DraftFields>) {
    setDrafts((prev) => {
      const current = prev[id];
      if (!current) return prev;
      return { ...prev, [id]: { ...current, ...patch } };
    });
  }

  function toggleTag(itemId: string, tagId: string) {
    setDrafts((prev) => {
      const cur = prev[itemId];
      if (!cur) return prev;
      const exists = cur.tagIds.includes(tagId);
      return {
        ...prev,
        [itemId]: {
          ...cur,
          tagIds: exists ? cur.tagIds.filter((t) => t !== tagId) : [...cur.tagIds, tagId],
        },
      };
    });
  }

  async function handleApprove(item: PendingTransaction) {
    const draft = drafts[item.id];
    if (!draft) return;

    setErrorMsg(null);
    const parsedAmount = parseFloat(draft.amount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Въведи валидна сума по-голяма от 0.');
      return;
    }
    if (!draft.accountId) {
      setErrorMsg('Избери сметка преди одобрение.');
      return;
    }
    if (!draft.categoryId) {
      setErrorMsg('Избери категория преди одобрение.');
      return;
    }

    setBusyId(item.id);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id ?? null;

      const occurredIso = draft.occurredAt
        ? new Date(draft.occurredAt).toISOString()
        : item.occurred_at;

      const { data: createdTx, error: txError } = await supabase
        .from('transactions')
        .insert({
          household_id: item.household_id,
          occurred_at: occurredIso,
          type: draft.type,
          amount_eur: Math.round(parsedAmount * 100) / 100,
          account_id: draft.accountId,
          to_account_id: null,
          category_id: draft.categoryId,
          note: draft.merchant.trim() || null,
          is_refund: false,
          external_hash: item.external_hash,
          created_by: userId,
        })
        .select('id')
        .single();

      if (txError) {
        if (txError.code === '23505') {
          setErrorMsg('Този запис вече съществува в транзакциите (същия external_hash). Можеш да го отхвърлиш.');
        } else {
          setErrorMsg('Грешка при одобрение: ' + txError.message);
        }
        setBusyId(null);
        return;
      }

      if (createdTx && draft.tagIds.length > 0) {
        await supabase
          .from('transaction_tags')
          .insert(draft.tagIds.map((tag_id) => ({ transaction_id: createdTx.id, tag_id })));
      }

      // Ако е избрано свързване с планирано събитие от Cash Flow
      if (createdTx && item.matched_plan_id && draft.linkPlan) {
        await supabase
          .from('cashflow_plans')
          .update({ status: 'paid', transaction_id: createdTx.id })
          .eq('id', item.matched_plan_id);
      }

      await supabase
        .from('pending_transactions')
        .update({ status: 'approved' })
        .eq('id', item.id);

      setItems((prev) => prev.filter((p) => p.id !== item.id));
      setHistoryItems((prev) => [{ ...item, status: 'approved' as const }, ...prev].slice(0, 30));
      window.dispatchEvent(new Event('budgetflow:inbox-updated'));
      showToast(
        item.matched_plan_id && draft.linkPlan
          ? 'Одобрено и свързано с Cash Flow плана!'
          : 'Транзакцията е одобрена и записана!'
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Грешка при запис.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(item: PendingTransaction) {
    setErrorMsg(null);
    setBusyId(item.id);
    try {
      const { error } = await supabase
        .from('pending_transactions')
        .update({ status: 'rejected' })
        .eq('id', item.id);

      if (error) {
        setErrorMsg('Грешка при отхвърляне: ' + error.message);
        setBusyId(null);
        return;
      }

      setItems((prev) => prev.filter((p) => p.id !== item.id));
      setHistoryItems((prev) => [{ ...item, status: 'rejected' as const }, ...prev].slice(0, 30));
      window.dispatchEvent(new Event('budgetflow:inbox-updated'));
      showToast('Записът е отхвърлен.');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Грешка при отхвърляне.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500/20 to-violet-500/20 border border-sky-400/25 flex items-center justify-center shrink-0">
            <Inbox className="w-5 h-5 text-sky-300" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
              Входящи (Кредитни карти)
            </h1>
            <p className="text-xs text-zinc-400">
              Автоматично засечени имейл плащания за бърз преглед и одобрение
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PushNotificationToggle
            onStatusMessage={(msg) => showToast(msg)}
            onErrorMessage={(msg) => setErrorMsg(msg)}
          />
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Обнови
          </button>
        </div>
      </div>

      {/* TOAST & ERROR */}
      {toast && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/35 px-4 py-3 text-xs sm:text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/35 px-4 py-3 text-xs sm:text-sm text-rose-300 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-rose-200">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TABS */}
      <div className="flex items-center gap-2 border-b border-white/[0.07] pb-3">
        <button
          type="button"
          onClick={() => setTab('pending')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
            tab === 'pending'
              ? 'bg-white text-zinc-950 shadow'
              : 'bg-white/[0.04] text-zinc-400 hover:text-white'
          }`}
        >
          <span>Чакащи</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
              tab === 'pending'
                ? 'bg-zinc-950/15 text-zinc-950'
                : items.length > 0
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-white/[0.08] text-zinc-400'
            }`}
          >
            {items.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab('history')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
            tab === 'history'
              ? 'bg-white text-zinc-950 shadow'
              : 'bg-white/[0.04] text-zinc-400 hover:text-white'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Обработени ({historyItems.length})</span>
        </button>
      </div>

      {/* LOADING */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-44 rounded-3xl bg-white/[0.03] border border-white/[0.06] animate-pulse"
            />
          ))}
        </div>
      ) : tab === 'pending' ? (
        items.length === 0 ? (
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-8 sm:p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            </div>
            <h2 className="text-base sm:text-lg font-semibold text-white">
              Няма чакащи транзакции
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-md mx-auto">
              Всички картови и банкови имейл известия са обработени. Новите имейли ще се появят тук
              автоматично от Gmail синхронизацията.
            </p>
            <div className="pt-2">
              <Link
                href="/add"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold transition"
              >
                <Plus className="w-4 h-4" />
                Добави ръчно
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => {
              const draft = drafts[item.id];
              if (!draft) return null;
              const dupTx = item.duplicate_of_tx_id ? dupTxMap[item.duplicate_of_tx_id] : undefined;
              const matchedPlan = item.matched_plan_id ? planMap[item.matched_plan_id] : undefined;
              const isBusy = busyId === item.id;
              const isEmailExpanded = Boolean(expandedEmailIds[item.id]);
              const catOptions = categoryOptionsByType[draft.type];

              return (
                <div
                  key={item.id}
                  className={`rounded-3xl border p-4 sm:p-5 space-y-4 min-w-0 transition ${
                    item.duplicate_of_tx_id
                      ? 'bg-amber-500/[0.04] border-amber-500/35'
                      : 'bg-white/[0.03] border-white/[0.08]'
                  }`}
                >
                  {/* ГОРНА ЛЕНТА С БАДЖОВЕ */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          draft.type === 'income'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        <Mail className="w-3 h-3" />
                        {draft.type === 'income' ? 'Приход от имейл' : 'Разход от имейл'}
                      </span>

                      {item.original_currency &&
                        item.original_currency !== 'EUR' &&
                        item.original_amount != null && (
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-sky-500/15 border border-sky-400/30 text-sky-200 tabular-nums">
                            {Number(item.original_amount).toFixed(2)} {item.original_currency} →{' '}
                            {fmtEur(Number(item.amount_eur))}
                          </span>
                        )}

                      {item.duplicate_of_tx_id && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 border border-amber-400/45 text-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                          Възможен дубликат
                        </span>
                      )}

                      {item.matched_plan_id && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-violet-500/20 border border-violet-400/45 text-violet-200">
                          <Link2 className="w-3.5 h-3.5 text-violet-300" />
                          Cash Flow план
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedEmailIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 transition shrink-0"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Имейл</span>
                      {isEmailExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {/* ПРЕДУПРЕЖДЕНИЕ ЗА ДУБЛИКАТ */}
                  {item.duplicate_of_tx_id && (
                    <div className="rounded-2xl bg-rose-500/10 border border-amber-400/35 px-3.5 py-2.5 text-xs space-y-1">
                      <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Открита е подобна съществуваща транзакция (±0.02 €, ±2 дни):</span>
                      </div>
                      {dupTx ? (
                        <p className="text-zinc-200 pl-5 break-words">
                          <strong className="text-white tabular-nums">
                            {fmtEur(Number(dupTx.amount_eur))}
                          </strong>{' '}
                          • {dupTx.note || 'Без бележка'} • {formatDateTimeBg(dupTx.occurred_at)}
                          {accById.get(dupTx.account_id)
                            ? ` • ${accById.get(dupTx.account_id)!.name}`
                            : ''}
                        </p>
                      ) : (
                        <p className="text-zinc-400 pl-5">
                          Оригиналната транзакция е вече въведена в историята. Провери преди да одобриш.
                        </p>
                      )}
                    </div>
                  )}

                  {/* СЪВПАДЕНИЕ С CASH FLOW ПЛАН */}
                  {item.matched_plan_id && (
                    <div className="rounded-2xl bg-violet-500/10 border border-violet-400/35 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Link2 className="w-4 h-4 text-violet-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-violet-200 font-semibold truncate">
                            {matchedPlan
                              ? `Планирано събитие: ${matchedPlan.title} (${fmtEur(
                                  Number(matchedPlan.amount_eur)
                                )})`
                              : 'Открито е съвпадение с планирано събитие в Cash Flow'}
                          </p>
                          {matchedPlan && (
                            <p className="text-[11px] text-violet-300/75">
                              Месец: {matchedPlan.year_month}
                            </p>
                          )}
                        </div>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-violet-100 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={draft.linkPlan}
                          onChange={(e) => updateDraft(item.id, { linkPlan: e.target.checked })}
                          className="w-4 h-4 accent-violet-400 rounded"
                        />
                        <span>Свържи с планираното събитие</span>
                      </label>
                    </div>
                  )}

                  {/* РАЗГЪВАЕМ ОРИГИНАЛЕН ИМЕЙЛ */}
                  {isEmailExpanded && (
                    <div className="rounded-2xl bg-black/30 border border-white/[0.07] p-3 text-xs space-y-1">
                      {item.raw_subject && (
                        <p className="text-zinc-200 font-medium break-words">
                          Тема: {item.raw_subject}
                        </p>
                      )}
                      {item.raw_snippet && (
                        <p className="text-zinc-400 leading-relaxed break-words">
                          {item.raw_snippet}
                        </p>
                      )}
                    </div>
                  )}

                  {/* ПОЛЕТА ЗА РЕДАКЦИЯ */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    {/* Тип + Сума */}
                    <div className="sm:col-span-4 flex gap-2 min-w-0">
                      <select
                        value={draft.type}
                        onChange={(e) =>
                          updateDraft(item.id, {
                            type: e.target.value as 'expense' | 'income',
                            categoryId: '',
                          })
                        }
                        aria-label="Тип"
                        className="rounded-xl bg-[#12151f] border border-white/[0.1] px-2.5 py-2.5 text-xs font-semibold text-white outline-none focus:border-emerald-400 shrink-0"
                      >
                        <option value="expense">Разход</option>
                        <option value="income">Приход</option>
                      </select>

                      <div className="relative flex-1 min-w-0">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-400">
                          €
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draft.amount}
                          onChange={(e) => updateDraft(item.id, { amount: e.target.value })}
                          placeholder="0.00"
                          className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] pl-7 pr-3 py-2.5 text-sm font-bold text-white tabular-nums outline-none focus:border-emerald-400"
                        />
                      </div>
                    </div>

                    {/* Търговец / Бележка */}
                    <div className="sm:col-span-5 min-w-0">
                      <input
                        type="text"
                        value={draft.merchant}
                        onChange={(e) => updateDraft(item.id, { merchant: e.target.value })}
                        placeholder="Търговец / Бележка"
                        className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-emerald-400"
                      />
                    </div>

                    {/* Дата и час */}
                    <div className="sm:col-span-3 min-w-0">
                      <div className="relative">
                        <Calendar className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="datetime-local"
                          value={draft.occurredAt}
                          onChange={(e) => updateDraft(item.id, { occurredAt: e.target.value })}
                          className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] pl-8 pr-2 py-2.5 text-xs text-zinc-200 outline-none focus:border-emerald-400"
                        />
                      </div>
                    </div>

                    {/* Сметка */}
                    <div className="sm:col-span-5 min-w-0">
                      <label className="block text-[11px] text-zinc-400 mb-1 flex items-center gap-1">
                        <CreditCard className="w-3 h-3" /> Сметка / Карта
                      </label>
                      <select
                        value={draft.accountId}
                        onChange={(e) => updateDraft(item.id, { accountId: e.target.value })}
                        className="w-full rounded-xl bg-[#12151f] border border-white/[0.1] px-3 py-2.5 text-xs text-white outline-none focus:border-sky-400"
                      >
                        <option value="">Избери сметка...</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Категория */}
                    <div className="sm:col-span-7 min-w-0">
                      <label className="block text-[11px] text-zinc-400 mb-1">Категория</label>
                      <select
                        value={draft.categoryId}
                        onChange={(e) => updateDraft(item.id, { categoryId: e.target.value })}
                        className="w-full rounded-xl bg-[#12151f] border border-white/[0.1] px-3 py-2.5 text-xs text-white outline-none focus:border-emerald-400"
                      >
                        <option value="">Избери категория...</option>
                        {catOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* ТАГОВЕ */}
                  {tags.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <TagIcon className="w-3 h-3 text-violet-400" />
                        <span>Тагове / Проекти</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map((t) => {
                          const active = draft.tagIds.includes(t.id);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => toggleTag(item.id, t.id)}
                              className={`px-2.5 py-1 rounded-full text-[11px] border transition ${
                                active
                                  ? 'bg-violet-500/25 border-violet-400 text-violet-200 font-semibold'
                                  : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              #{t.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* БУТОНИ ЗА ДЕЙСТВИЕ */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReject(item)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-zinc-300 hover:text-rose-200 text-xs font-semibold transition disabled:opacity-50"
                    >
                      <X className="w-4 h-4" />
                      Отхвърли
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleApprove(item)}
                      className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 text-xs font-bold shadow-lg shadow-emerald-500/20 transition disabled:opacity-50"
                    >
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      {isBusy ? 'Обработка...' : 'Одобри'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : historyItems.length === 0 ? (
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-8 text-center text-xs sm:text-sm text-zinc-400">
          Все още няма обработени имейл записи.
        </div>
      ) : (
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] divide-y divide-white/[0.06] overflow-hidden">
          {historyItems.map((h) => (
            <div
              key={h.id}
              className="px-4 py-3 flex items-center justify-between gap-3 min-w-0"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {h.merchant || h.raw_subject || 'Транзакция'}
                </p>
                <p className="text-[11px] text-zinc-400">
                  {formatDateTimeBg(h.occurred_at)}
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-sm font-bold text-zinc-200 tabular-nums">
                  {fmtEur(Number(h.amount_eur))}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    h.status === 'approved'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-zinc-500/15 text-zinc-400 border border-zinc-500/30'
                  }`}
                >
                  {h.status === 'approved' ? 'Одобрен' : 'Отхвърлен'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
