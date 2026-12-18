'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Trash2,
  Tag as TagIcon,
  Calendar,
  X,
  ArrowRightLeft,
  Pencil,
  Check,
  RotateCcw,
  Split,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, Category, Tag, fmtEur } from '@/lib/types';

interface FullTx {
  id: string;
  occurred_at: string;
  type: 'expense' | 'income' | 'transfer' | 'adjustment';
  amount_eur: number;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  note: string | null;
  is_refund: boolean;
  split_group_id: string | null;
  transaction_tags?: { tag_id: string; tags: { id: string; name: string; color: string } | null }[];
}

function toLocalDateTimeInput(iso: string) {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const TX_SELECT =
  'id, occurred_at, type, amount_eur, account_id, to_account_id, category_id, note, is_refund, split_group_id, transaction_tags(tag_id, tags(id, name, color))';

export default function TransactionsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [monthDate, setMonthDate] = useState<Date | null>(null);
  const [allTime, setAllTime] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCatId, setSelectedCatId] = useState('');
  const [selectedTagId, setSelectedTagId] = useState('');
  const [allTimeLimit, setAllTimeLimit] = useState(300);
  const [expandedSplitId, setExpandedSplitId] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [txs, setTxs] = useState<FullTx[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Състояние на модала за редакция
  const [editingTx, setEditingTx] = useState<FullTx | null>(null);
  const [editType, setEditType] = useState<'expense' | 'income' | 'transfer' | 'adjustment'>('expense');
  const [editAmount, setEditAmount] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editAccountId, setEditAccountId] = useState('');
  const [editToAccountId, setEditToAccountId] = useState('');
  const [editParentCatId, setEditParentCatId] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editTagIds, setEditTagIds] = useState<string[]>([]);
  const [editOccurredAt, setEditOccurredAt] = useState('');
  const [editIsRefund, setEditIsRefund] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const now = new Date();
    setMonthDate(new Date(now.getFullYear(), now.getMonth(), 1));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    async function loadMeta() {
      const [accRes, catRes, tagRes] = await Promise.all([
        supabase.from('accounts').select('*').order('sort_order'),
        supabase.from('categories').select('*').order('sort_order'),
        supabase.from('tags').select('*').order('name'),
      ]);
      if (accRes.data) setAccounts(accRes.data as Account[]);
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (tagRes.data) setTags(tagRes.data as Tag[]);
    }
    loadMeta();
  }, [supabase]);

  useEffect(() => {
    if (!monthDate && !allTime) return;
    let active = true;

    async function loadTxs() {
      setLoading(true);

      let tagTxIds: string[] | null = null;
      if (selectedTagId) {
        const collected: string[] = [];
        let from = 0;
        while (true) {
          const { data } = await supabase
            .from('transaction_tags')
            .select('transaction_id')
            .eq('tag_id', selectedTagId)
            .range(from, from + 999);
          if (!data || data.length === 0) break;
          collected.push(...data.map((r) => r.transaction_id));
          if (data.length < 1000) break;
          from += 1000;
        }
        tagTxIds = collected;
        if (tagTxIds.length === 0) {
          if (active) {
            setTxs([]);
            setLoading(false);
          }
          return;
        }
      }

      let catFilterIds: string[] | null = null;
      if (selectedCatId) {
        const children = categories.filter((c) => c.parent_id === selectedCatId).map((c) => c.id);
        catFilterIds = [selectedCatId, ...children];
      }

      const startIso =
        !allTime && monthDate
          ? new Date(monthDate.getFullYear(), monthDate.getMonth(), 1).toISOString()
          : null;
      const endIso =
        !allTime && monthDate
          ? new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1).toISOString()
          : null;

      let rows: FullTx[] = [];

      if (tagTxIds) {
        for (let i = 0; i < tagTxIds.length; i += 200) {
          const chunk = tagTxIds.slice(i, i + 200);
          let q = supabase.from('transactions').select(TX_SELECT).in('id', chunk);
          if (startIso && endIso) q = q.gte('occurred_at', startIso).lt('occurred_at', endIso);
          if (catFilterIds) q = q.in('category_id', catFilterIds);
          const { data } = await q;
          if (data) rows.push(...(data as unknown as FullTx[]));
        }
        rows.sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime());
      } else {
        let q = supabase.from('transactions').select(TX_SELECT).order('occurred_at', { ascending: false });
        if (startIso && endIso) {
          q = q.gte('occurred_at', startIso).lt('occurred_at', endIso).limit(1000);
        } else {
          if (catFilterIds) q = q.in('category_id', catFilterIds);
          if (debouncedSearch) q = q.ilike('note', `%${debouncedSearch}%`);
          q = q.limit(allTimeLimit);
        }
        const { data } = await q;
        if (data) rows = data as unknown as FullTx[];
      }

      if (!active) return;
      setTxs(rows);
      setLoading(false);
    }

    loadTxs();
    return () => {
      active = false;
    };
  }, [monthDate, allTime, selectedTagId, selectedCatId, debouncedSearch, allTimeLimit, categories, reloadKey, supabase]);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const activeParentCategories = useMemo(
    () => categories.filter((c) => !c.parent_id && !c.is_archived),
    [categories]
  );

  const editParentOptions = useMemo(
    () => categories.filter((c) => !c.parent_id && !c.is_archived && c.type === editType),
    [categories, editType]
  );

  const editSubOptions = useMemo(
    () => categories.filter((c) => c.parent_id === editParentCatId && !c.is_archived),
    [categories, editParentCatId]
  );

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  }

  function openEditModal(tx: FullTx) {
    setEditingTx(tx);
    setEditType(tx.type);
    setEditAmount(String(Math.abs(Number(tx.amount_eur))));
    setEditNote(tx.note ?? '');
    setEditAccountId(tx.account_id);
    setEditToAccountId(tx.to_account_id ?? accounts.find((a) => a.id !== tx.account_id)?.id ?? '');
    setEditOccurredAt(toLocalDateTimeInput(tx.occurred_at));
    setEditIsRefund(Boolean(tx.is_refund || (tx.type === 'expense' && Number(tx.amount_eur) < 0)));
    setEditTagIds((tx.transaction_tags ?? []).map((tt) => tt.tag_id));

    if (tx.category_id) {
      const cat = catById.get(tx.category_id);
      setEditParentCatId(cat?.parent_id ?? tx.category_id);
      setEditCategoryId(tx.category_id);
    } else {
      setEditParentCatId('');
      setEditCategoryId('');
    }
  }

  function selectEditParent(cat: Category) {
    setEditParentCatId(cat.id);
    const subs = categories.filter((c) => c.parent_id === cat.id && !c.is_archived);
    setEditCategoryId(subs.length > 0 ? subs[0].id : cat.id);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx) return;

    const parsed = parseFloat(editAmount.replace(',', '.'));
    if (isNaN(parsed) || parsed <= 0) return alert('Въведи валидна сума.');
    if (editType === 'transfer' && editAccountId === editToAccountId) {
      return alert('Сметките за прехвърляне трябва да са различни.');
    }
    if ((editType === 'expense' || editType === 'income') && !editCategoryId) {
      return alert('Избери категория.');
    }

    setSavingEdit(true);

    let finalAmount = Math.abs(parsed);
    if (editType === 'expense' && editIsRefund) finalAmount = -Math.abs(parsed);
    else if (editType === 'adjustment' && Number(editingTx.amount_eur) < 0) finalAmount = -Math.abs(parsed);

    const { error } = await supabase
      .from('transactions')
      .update({
        occurred_at: new Date(editOccurredAt).toISOString(),
        type: editType,
        amount_eur: finalAmount,
        account_id: editAccountId,
        to_account_id: editType === 'transfer' ? editToAccountId : null,
        category_id: editType === 'expense' || editType === 'income' ? editCategoryId : null,
        note: editNote.trim() || null,
        is_refund: editType === 'expense' && editIsRefund,
      })
      .eq('id', editingTx.id);

    if (error) {
      alert('Грешка при редакция: ' + error.message);
      setSavingEdit(false);
      return;
    }

    await supabase.from('transaction_tags').delete().eq('transaction_id', editingTx.id);
    if (editType !== 'transfer' && editTagIds.length > 0) {
      await supabase
        .from('transaction_tags')
        .insert(editTagIds.map((tag_id) => ({ transaction_id: editingTx.id, tag_id })));
    }

    setSavingEdit(false);
    setEditingTx(null);
    setReloadKey((k) => k + 1);
    notify('Транзакцията е обновена.');
  }

  async function handleDelete(id: string) {
    if (!confirm('Сигурен ли си, че искаш да изтриеш тази транзакция?')) return;
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (!error) {
      setTxs((prev) => prev.filter((t) => t.id !== id));
      if (editingTx?.id === id) setEditingTx(null);
      notify('Транзакцията е изтрита.');
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return txs.filter((tx) => {
      if (selectedCatId) {
        const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
        if (tx.category_id !== selectedCatId && cat?.parent_id !== selectedCatId) return false;
      }
      if (q) {
        const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
        const parent = cat?.parent_id ? catById.get(cat.parent_id) : undefined;
        const hay = `${tx.note ?? ''} ${cat?.name ?? ''} ${parent?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [txs, search, selectedCatId, catById]);

  const summary = useMemo(() => {
    let inc = 0;
    let exp = 0;
    for (const tx of filtered) {
      const amt = Number(tx.amount_eur);
      if (tx.type === 'income') inc += amt;
      if (tx.type === 'expense') exp += amt;
    }
    return { inc, exp, count: filtered.length };
  }, [filtered]);

  const groupedByDay = useMemo(() => {
    const map = new Map<
      string,
      {
        dayNum: string;
        weekday: string;
        monthYear: string;
        dayIncome: number;
        dayExpense: number;
        items: FullTx[];
      }
    >();

    for (const tx of filtered) {
      const d = new Date(tx.occurred_at);
      const sortKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;

      const existing = map.get(sortKey) ?? {
        dayNum: String(d.getDate()).padStart(2, '0'),
        weekday: d.toLocaleDateString('bg-BG', { weekday: 'short' }),
        monthYear: d.toLocaleDateString('bg-BG', { month: 'short', year: 'numeric' }),
        dayIncome: 0,
        dayExpense: 0,
        items: [],
      };

      const amt = Number(tx.amount_eur);
      if (tx.type === 'income') existing.dayIncome += amt;
      if (tx.type === 'expense') existing.dayExpense += amt;
      existing.items.push(tx);
      map.set(sortKey, existing);
    }

    return Array.from(map.entries());
  }, [filtered]);

  function selectTag(tagId: string) {
    if (selectedTagId === tagId) {
      setSelectedTagId('');
      setAllTime(false);
    } else {
      setSelectedTagId(tagId);
      setAllTime(true);
    }
  }

  const activeTagObj = tags.find((t) => t.id === selectedTagId);
  const monthLabel = monthDate
    ? monthDate.toLocaleDateString('bg-BG', { month: 'long', year: 'numeric' })
    : '...';

  return (
    <div className="space-y-4 sm:space-y-5 w-full min-w-0">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">История</h1>
            {toast && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">
                <Check className="w-3 h-3" /> {toast}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-zinc-400">
            Кликни върху транзакция за редакция или филтрирай по #таг
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setAllTime((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-medium border transition ${
              allTime
                ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            {allTime ? 'Всички' : 'Месец'}
          </button>

          {!allTime && (
            <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1">
              <button
                onClick={() =>
                  setMonthDate((p) => (p ? new Date(p.getFullYear(), p.getMonth() - 1, 1) : null))
                }
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-xs font-semibold capitalize text-white min-w-[108px] text-center">
                {monthLabel}
              </span>
              <button
                onClick={() =>
                  setMonthDate((p) => (p ? new Date(p.getFullYear(), p.getMonth() + 1, 1) : null))
                }
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ФИЛТРИ */}
      <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-7 relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Търси бележка или категория..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] pl-10 pr-3 py-2 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/50"
            />
          </div>

          <select
            value={selectedCatId}
            onChange={(e) => setSelectedCatId(e.target.value)}
            className="sm:col-span-5 rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2 text-sm text-zinc-200 outline-none"
          >
            <option value="">Всички категории</option>
            {activeParentCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.name}
              </option>
            ))}
          </select>
        </div>

        {tags.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            <span className="text-[11px] text-zinc-500 flex items-center gap-1">
              <TagIcon className="w-3 h-3" /> Проекти:
            </span>
            {tags.map((t) => {
              const active = selectedTagId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTag(t.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] border transition ${
                    active
                      ? 'bg-violet-500 text-white border-violet-400 font-semibold'
                      : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white'
                  }`}
                >
                  #{t.name}
                </button>
              );
            })}
            {(selectedTagId || selectedCatId || search) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedTagId('');
                  setSelectedCatId('');
                  setSearch('');
                  setAllTime(false);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] text-rose-300 bg-rose-500/10"
              >
                <X className="w-3 h-3" /> Изчисти
              </button>
            )}
          </div>
        )}
      </div>

      {/* КОМПАКТНО ОБОБЩЕНИЕ (БЕЗ ОТРЯЗВАНЕ НА iPHONE) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="min-w-0 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-2.5 sm:p-4">
          <p className="text-[11px] sm:text-xs text-zinc-400 truncate">Приходи</p>
          <p className="mt-0.5 text-sm sm:text-xl font-bold text-emerald-400 tabular-nums truncate">
            {fmtEur(summary.inc)}
          </p>
        </div>
        <div className="min-w-0 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-2.5 sm:p-4">
          <p className="text-[11px] sm:text-xs text-zinc-400 truncate">
            {activeTagObj ? `#${activeTagObj.name}` : 'Разходи'}
          </p>
          <p className="mt-0.5 text-sm sm:text-xl font-bold text-rose-400 tabular-nums truncate">
            {fmtEur(summary.exp)}
          </p>
        </div>
        <div className="min-w-0 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-2.5 sm:p-4">
          <p className="text-[11px] sm:text-xs text-zinc-400 truncate">Нето ({summary.count})</p>
          <p
            className={`mt-0.5 text-sm sm:text-xl font-bold tabular-nums truncate ${
              summary.inc - summary.exp >= 0 ? 'text-sky-400' : 'text-amber-400'
            }`}
          >
            {fmtEur(summary.inc - summary.exp)}
          </p>
        </div>
      </div>

      {/* ХРОНОЛОГИЧЕН СПИСЪК ДЕН ПО ДЕН */}
      {loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-24 rounded-3xl bg-white/[0.04]" />
          <div className="h-24 rounded-3xl bg-white/[0.04]" />
        </div>
      ) : groupedByDay.length === 0 ? (
        <div className="rounded-3xl bg-white/[0.02] border border-white/[0.06] py-14 text-center text-sm text-zinc-500">
          Няма намерени транзакции за тези критерии.
        </div>
      ) : (
        <div className="space-y-3.5">
          {groupedByDay.map(([sortKey, day]) => (
            <div
              key={sortKey}
              className="rounded-3xl bg-white/[0.03] border border-white/[0.07] overflow-hidden"
            >
              <div className="px-3.5 sm:px-5 py-2.5 bg-white/[0.025] border-b border-white/[0.06] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg sm:text-xl font-bold text-white tabular-nums">{day.dayNum}</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-white/[0.08] text-[10px] font-semibold uppercase text-zinc-300">
                    {day.weekday}
                  </span>
                  <span className="text-[11px] text-zinc-500 capitalize truncate">{day.monthYear}</span>
                </div>

                <div className="flex items-center gap-2.5 text-xs font-semibold tabular-nums shrink-0">
                  {day.dayIncome > 0 && (
                    <span className="text-emerald-400 whitespace-nowrap">+{fmtEur(day.dayIncome)}</span>
                  )}
                  {day.dayExpense !== 0 && (
                    <span
                      className={`whitespace-nowrap ${
                        day.dayExpense > 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {day.dayExpense > 0
                        ? `-${fmtEur(day.dayExpense)}`
                        : `+${fmtEur(Math.abs(day.dayExpense))}`}
                    </span>
                  )}
                </div>
              </div>

              <div className="divide-y divide-white/[0.05]">
                {(() => {
                  const entries: (
                    | { kind: 'single'; tx: FullTx }
                    | { kind: 'split'; groupId: string; items: FullTx[] }
                  )[] = [];
                  const seenGroups = new Set<string>();

                  for (const tx of day.items) {
                    if (tx.split_group_id) {
                      if (seenGroups.has(tx.split_group_id)) continue;
                      const members = day.items.filter((x) => x.split_group_id === tx.split_group_id);
                      if (members.length > 1) {
                        seenGroups.add(tx.split_group_id);
                        entries.push({ kind: 'split', groupId: tx.split_group_id, items: members });
                        continue;
                      }
                    }
                    entries.push({ kind: 'single', tx });
                  }

                  const renderRow = (tx: FullTx, nested = false) => {
                    const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
                    const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
                    const acc = accById.get(tx.account_id);
                    const toAcc = tx.to_account_id ? accById.get(tx.to_account_id) : undefined;
                    const timeStr = new Date(tx.occurred_at).toLocaleTimeString('bg-BG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const txTags = (tx.transaction_tags ?? [])
                      .map((x) => x.tags)
                      .filter((t): t is { id: string; name: string; color: string } => Boolean(t));

                    return (
                      <div
                        key={tx.id}
                        onClick={() => openEditModal(tx)}
                        className={`${
                          nested ? 'pl-9 sm:pl-12 pr-3.5 sm:pr-5 py-2.5 bg-black/25' : 'px-3.5 sm:px-5 py-3'
                        } flex items-center justify-between gap-2.5 hover:bg-white/[0.04] cursor-pointer group transition`}
                      >
                        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                          <span
                            className={`${
                              nested ? 'w-8 h-8 text-sm' : 'w-9 h-9 sm:w-10 sm:h-10 text-sm sm:text-base'
                            } rounded-xl flex items-center justify-center shrink-0`}
                            style={{ backgroundColor: `${parent?.color ?? '#38bdf8'}22` }}
                          >
                            {tx.type === 'transfer' ? (
                              <ArrowRightLeft className="w-4 h-4 text-sky-400" />
                            ) : (
                              parent?.icon ?? '💳'
                            )}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-medium text-zinc-100 truncate">
                                {tx.type === 'transfer'
                                  ? `${acc?.name ?? ''} → ${toAcc?.name ?? ''}`
                                  : tx.note || cat?.name || 'Корекция на салдо'}
                              </p>
                              <Pencil className="w-3 h-3 text-zinc-500 opacity-0 group-hover:opacity-100 transition shrink-0 hidden sm:inline" />
                            </div>

                            <div className="flex items-center gap-1 text-[11px] sm:text-xs text-zinc-400 flex-wrap mt-0.5">
                              {cat && (
                                <span className="text-zinc-300 truncate max-w-[160px] sm:max-w-none">
                                  {parent && parent.id !== cat.id ? `${parent.name} › ${cat.name}` : cat.name}
                                </span>
                              )}
                              {!nested && tx.type !== 'transfer' && acc && (
                                <>
                                  <span>•</span>
                                  <span>{acc.name}</span>
                                </>
                              )}
                              {!nested && (
                                <>
                                  <span>•</span>
                                  <span className="text-zinc-500">{timeStr}</span>
                                </>
                              )}
                              {!nested &&
                                txTags.map((tg) => (
                                  <span
                                    key={tg.id}
                                    className="px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-[10px]"
                                  >
                                    #{tg.name}
                                  </span>
                                ))}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`text-xs sm:text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                            tx.type === 'transfer'
                              ? 'text-sky-400'
                              : tx.type === 'income' || tx.amount_eur < 0
                              ? 'text-emerald-400'
                              : 'text-zinc-100'
                          }`}
                        >
                          {tx.type === 'transfer'
                            ? fmtEur(Math.abs(Number(tx.amount_eur)))
                            : tx.type === 'income' || tx.amount_eur < 0
                            ? `+${fmtEur(Math.abs(Number(tx.amount_eur)))}`
                            : `-${fmtEur(Math.abs(Number(tx.amount_eur)))}`}
                        </span>
                      </div>
                    );
                  };

                  return entries.map((entry) => {
                    if (entry.kind === 'single') return renderRow(entry.tx, false);

                    const first = entry.items[0];
                    const total = entry.items.reduce((s, x) => s + Number(x.amount_eur), 0);
                    const acc = accById.get(first.account_id);
                    const isOpen = expandedSplitId === entry.groupId;
                    const groupTitle = (first.note ?? 'Разделена покупка').split(' — ')[0];
                    const timeStr = new Date(first.occurred_at).toLocaleTimeString('bg-BG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const groupTags = (first.transaction_tags ?? [])
                      .map((x) => x.tags)
                      .filter((t): t is { id: string; name: string; color: string } => Boolean(t));
                    const isPositive = first.type === 'income' || total < 0;

                    return (
                      <div key={entry.groupId}>
                        <div
                          onClick={() => setExpandedSplitId(isOpen ? null : entry.groupId)}
                          className="px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2.5 hover:bg-white/[0.04] cursor-pointer transition"
                        >
                          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                            <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-500/15 flex items-center justify-center shrink-0">
                              <Split className="w-4 h-4 text-amber-400" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-sm font-medium text-white truncate">{groupTitle}</p>
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                                  Split • {entry.items.length}
                                </span>
                                <ChevronDown
                                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                                    isOpen ? 'rotate-180' : ''
                                  }`}
                                />
                              </div>
                              <div className="flex items-center gap-1 text-[11px] text-zinc-400 flex-wrap mt-0.5">
                                {acc && <span>{acc.name}</span>}
                                <span>•</span>
                                <span className="text-zinc-500">{timeStr}</span>
                                {groupTags.map((tg) => (
                                  <span
                                    key={tg.id}
                                    className="px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-[10px]"
                                  >
                                    #{tg.name}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap shrink-0 ${
                              isPositive ? 'text-emerald-400' : 'text-zinc-100'
                            }`}
                          >
                            {isPositive ? '+' : '-'}
                            {fmtEur(Math.abs(total))}
                          </span>
                        </div>

                        {isOpen && (
                          <div className="divide-y divide-white/[0.04] border-t border-white/[0.05]">
                            {entry.items.map((subTx) => renderRow(subTx, true))}
                          </div>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          ))}

          {allTime && !selectedTagId && txs.length >= allTimeLimit && (
            <button
              type="button"
              onClick={() => setAllTimeLimit((n) => n + 300)}
              className="w-full py-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-semibold text-zinc-300 transition"
            >
              Зареди още записи...
            </button>
          )}
        </div>
      )}

      {/* МОДАЛ ЗА РЕДАКЦИЯ */}
      {editingTx && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingTx(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEdit}
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#10131d] border border-white/[0.1] p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-lg font-bold text-white">Редактирай транзакция</h2>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editType !== 'adjustment' && (
              <div className="grid grid-cols-3 bg-white/[0.04] p-1 rounded-2xl">
                {(
                  [
                    { id: 'expense', label: 'Разход' },
                    { id: 'income', label: 'Приход' },
                    { id: 'transfer', label: 'Прехвърляне' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setEditType(t.id);
                      setEditParentCatId('');
                      setEditCategoryId('');
                    }}
                    className={`py-2 rounded-xl text-xs font-semibold transition ${
                      editType === t.id ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">Сума (€)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] px-3 py-2.5 text-lg font-bold text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400 block mb-1">Дата и час</label>
                <input
                  type="datetime-local"
                  required
                  value={editOccurredAt}
                  onChange={(e) => setEditOccurredAt(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] px-2.5 py-2.5 text-xs text-white outline-none h-[46px]"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-zinc-400 block mb-1">Бележка</label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Напр. Лидл, Вода, Кредит..."
                className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  {editType === 'transfer' ? 'От сметка' : 'Сметка'}
                </label>
                <select
                  value={editAccountId}
                  onChange={(e) => setEditAccountId(e.target.value)}
                  className="w-full rounded-xl bg-[#161a26] border border-white/[0.1] px-3 py-2.5 text-sm text-white"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              {editType === 'transfer' && (
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Към сметка</label>
                  <select
                    value={editToAccountId}
                    onChange={(e) => setEditToAccountId(e.target.value)}
                    className="w-full rounded-xl bg-[#161a26] border border-white/[0.1] px-3 py-2.5 text-sm text-white"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {(editType === 'expense' || editType === 'income') && (
              <div className="space-y-2.5">
                <label className="text-xs text-zinc-400 block">Категория</label>
                <div className="flex flex-wrap gap-1.5">
                  {editParentOptions.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => selectEditParent(c)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs border transition ${
                        editParentCatId === c.id
                          ? 'bg-white text-zinc-950 border-white font-semibold'
                          : 'bg-white/[0.04] border-white/[0.08] text-zinc-300'
                      }`}
                    >
                      {c.icon} {c.name}
                    </button>
                  ))}
                </div>

                {editSubOptions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.06]">
                    {editSubOptions.map((sc) => (
                      <button
                        type="button"
                        key={sc.id}
                        onClick={() => setEditCategoryId(sc.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs border ${
                          editCategoryId === sc.id
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-medium'
                            : 'bg-white/[0.03] border-white/[0.07] text-zinc-400'
                        }`}
                      >
                        ↳ {sc.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {editType !== 'transfer' && tags.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs text-zinc-400 block">Тагове</label>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((t) => {
                    const active = editTagIds.includes(t.id);
                    return (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() =>
                          setEditTagIds((prev) =>
                            active ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-xs border ${
                          active
                            ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                            : 'bg-white/[0.03] border-white/[0.07] text-zinc-400'
                        }`}
                      >
                        #{t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {editType === 'expense' && (
              <label className="flex items-center justify-between pt-2 border-t border-white/[0.06] cursor-pointer">
                <span className="flex items-center gap-2 text-xs text-zinc-300">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  Възстановяване към категория (минус разход)
                </span>
                <input
                  type="checkbox"
                  checked={editIsRefund}
                  onChange={(e) => setEditIsRefund(e.target.checked)}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>
            )}

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => handleDelete(editingTx.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-sm font-medium transition"
              >
                <Trash2 className="w-4 h-4" /> Изтрий
              </button>

              <button
                type="submit"
                disabled={savingEdit}
                className="flex-1 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm disabled:opacity-50 transition"
              >
                {savingEdit ? 'Записване...' : 'Запази промените'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
