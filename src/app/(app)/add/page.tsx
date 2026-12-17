'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Plus,
  Sparkles,
  CreditCard,
  Banknote,
  Ticket,
  Calendar,
  RotateCcw,
  Check,
  Tag as TagIcon,
  ArrowRightLeft,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, Category, NoteSuggestion, Tag } from '@/lib/types';

function getLocalDateTimeValue() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export default function AddTransactionPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [householdId, setHouseholdId] = useState<string>('');
  const [txType, setTxType] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [parentCatId, setParentCatId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const [isRefund, setIsRefund] = useState(false);
  const [occurredAt, setOccurredAt] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [suggestions, setSuggestions] = useState<NoteSuggestion[]>([]);

  useEffect(() => {
    setOccurredAt(getLocalDateTimeValue());

    async function init() {
      const [hhRes, accRes, catRes, tagRes, sugRes] = await Promise.all([
        supabase.from('households').select('id').limit(1).single(),
        supabase.from('accounts').select('*').eq('is_archived', false).order('sort_order'),
        supabase.from('categories').select('*').eq('is_archived', false).order('sort_order'),
        supabase.from('tags').select('*').eq('is_active', true).order('name'),
        supabase.from('note_suggestions').select('*').limit(500),
      ]);

      if (hhRes.data) setHouseholdId(hhRes.data.id);
      if (accRes.data) {
        const accs = accRes.data as Account[];
        setAccounts(accs);
        if (accs[0]) setAccountId(accs[0].id);
        if (accs[1]) setToAccountId(accs[1].id);
      }
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (tagRes.data) setTags(tagRes.data as Tag[]);
      if (sugRes.data) setSuggestions(sugRes.data as NoteSuggestion[]);
    }
    init();
  }, [supabase]);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const parentCategories = useMemo(
    () => categories.filter((c) => !c.parent_id && c.type === txType),
    [categories, txType]
  );

  const subCategories = useMemo(
    () => categories.filter((c) => c.parent_id === parentCatId),
    [categories, parentCatId]
  );

  const filteredSuggestions = useMemo(() => {
    const q = note.trim().toLowerCase();
    if (q.length < 2 || txType === 'transfer') return [];
    return suggestions
      .filter((s) => s.type === txType && s.note.toLowerCase().includes(q))
      .slice(0, 6);
  }, [note, suggestions, txType]);

  function applySuggestion(s: NoteSuggestion) {
    setNote(s.note);
    setShowSuggestions(false);
    if (s.account_id) setAccountId(s.account_id);
    if (s.category_id) {
      const cat = catById.get(s.category_id);
      if (cat) {
        setParentCatId(cat.parent_id ?? cat.id);
        setCategoryId(cat.id);
      }
    }
  }

  function selectParent(cat: Category) {
    setParentCatId(cat.id);
    const children = categories.filter((c) => c.parent_id === cat.id);
    setCategoryId(children.length > 0 ? children[0].id : cat.id);
  }

  async function handleAddTag() {
    const clean = newTagName.trim().replace(/^#/, '');
    if (!clean || !householdId) return;

    const existing = tags.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (existing) {
      if (!selectedTags.includes(existing.id)) {
        setSelectedTags((prev) => [...prev, existing.id]);
      }
      setNewTagName('');
      return;
    }

    const { data, error } = await supabase
      .from('tags')
      .insert({ household_id: householdId, name: clean, tag_type: 'project', color: '#8b5cf6' })
      .select()
      .single();

    if (!error && data) {
      setTags((prev) => [...prev, data as Tag]);
      setSelectedTags((prev) => [...prev, data.id]);
      setNewTagName('');
    }
  }

  async function saveTransaction(keepAdding: boolean) {
    setErrorMsg(null);
    const parsed = parseFloat(amount.replace(',', '.'));

    if (!parsed || parsed <= 0) {
      setErrorMsg('Въведи валидна сума по-голяма от 0.');
      return;
    }
    if (!householdId || !accountId) {
      setErrorMsg('Избери сметка.');
      return;
    }
    if (txType === 'transfer' && accountId === toAccountId) {
      setErrorMsg('Изходната и целевата сметка трябва да са различни.');
      return;
    }
    if (txType !== 'transfer' && !categoryId) {
      setErrorMsg('Избери категория.');
      return;
    }

    setSaving(true);
    const finalAmount = txType === 'expense' && isRefund ? -Math.abs(parsed) : Math.abs(parsed);
    const { data: userRes } = await supabase.auth.getUser();

    const { data: tx, error } = await supabase
      .from('transactions')
      .insert({
        household_id: householdId,
        occurred_at: occurredAt ? new Date(occurredAt).toISOString() : new Date().toISOString(),
        type: txType,
        amount_eur: finalAmount,
        account_id: accountId,
        to_account_id: txType === 'transfer' ? toAccountId : null,
        category_id: txType === 'transfer' ? null : categoryId,
        note: note.trim() || null,
        is_refund: txType === 'expense' && isRefund,
        created_by: userRes.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) {
      setErrorMsg('Грешка при запис: ' + error.message);
      setSaving(false);
      return;
    }

    if (tx && selectedTags.length > 0) {
      await supabase
        .from('transaction_tags')
        .insert(selectedTags.map((tag_id) => ({ transaction_id: tx.id, tag_id })));
    }

    setSaving(false);

    if (keepAdding) {
      setAmount('');
      setNote('');
      setIsRefund(false);
      setOccurredAt(getLocalDateTimeValue());
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } else {
      router.push('/');
      router.refresh();
    }
  }

  function accountIcon(type: string) {
    if (type === 'cash') return <Banknote className="w-4 h-4 text-emerald-400" />;
    if (type === 'voucher') return <Ticket className="w-4 h-4 text-amber-400" />;
    return <CreditCard className="w-4 h-4 text-sky-400" />;
  }

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-zinc-400 hover:text-white transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Нова транзакция</h1>
            <p className="text-xs text-zinc-400">Бърз запис в EUR с автоматични подсказки</p>
          </div>
        </div>

        {savedToast && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            <Check className="w-3.5 h-3.5" /> Записано!
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-sm text-rose-300">
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveTransaction(false);
        }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      >
        {/* ЛЯВА КОЛОНА: ТИП, СУМА, БЕЛЕЖКА И КАТЕГОРИИ */}
        <div className="lg:col-span-7 space-y-5">
          {/* Тип транзакция + Сума */}
          <div className="rounded-3xl bg-gradient-to-br from-[#131826] via-[#0e121d] to-[#0a0d14] border border-white/[0.08] p-6 space-y-5">
            <div className="grid grid-cols-3 bg-white/[0.04] p-1 rounded-2xl border border-white/[0.06]">
              {(
                [
                  { id: 'expense', label: 'Разход', active: 'bg-rose-500 text-white shadow-lg shadow-rose-500/25' },
                  { id: 'income', label: 'Приход', active: 'bg-emerald-500 text-zinc-950 shadow-lg shadow-emerald-500/25' },
                  { id: 'transfer', label: 'Прехвърляне', active: 'bg-sky-500 text-zinc-950 shadow-lg shadow-sky-500/25' },
                ] as const
              ).map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => {
                    setTxType(t.id);
                    setParentCatId('');
                    setCategoryId('');
                    setErrorMsg(null);
                  }}
                  className={`py-2.5 rounded-xl text-sm font-semibold transition ${
                    txType === t.id ? t.active : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-baseline gap-3 border-b border-white/[0.08] pb-3">
              <span className="text-3xl font-bold text-zinc-500">€</span>
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-transparent text-5xl font-bold tracking-tight text-white tabular-nums outline-none placeholder:text-zinc-700"
              />
            </div>

            {/* Бележка + Autocomplete */}
            <div className="relative">
              <div className="relative">
                <Sparkles className="w-4 h-4 text-emerald-400/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Бележка (напр. Лидл, Вода, Гориво Рени...)"
                  value={note}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setShowSuggestions(true);
                  }}
                  className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] pl-10 pr-4 py-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60 transition"
                />
              </div>

              {showSuggestions && filteredSuggestions.length > 0 && (
                <div className="absolute inset-x-0 top-13 bg-[#141824] border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/70 z-30 overflow-hidden divide-y divide-white/[0.05]">
                  {filteredSuggestions.map((s) => {
                    const cat = s.category_id ? catById.get(s.category_id) : undefined;
                    const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
                    return (
                      <button
                        type="button"
                        key={`${s.note}-${s.category_id}`}
                        onMouseDown={() => applySuggestion(s)}
                        className="w-full text-left px-4 py-2.5 text-sm hover:bg-white/[0.06] flex items-center justify-between gap-2 transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-zinc-100 font-medium truncate">{s.note}</span>
                          {cat && (
                            <span className="text-xs text-zinc-400 truncate">
                              • {parent?.icon} {cat.name}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0">{s.freq}x</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Категории и Подкатегории */}
          {txType !== 'transfer' && (
            <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Категория</h2>
                {categoryId && (
                  <span className="text-xs text-emerald-400">
                    Избрано: {catById.get(categoryId)?.name}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {parentCategories.map((c) => {
                  const active = parentCatId === c.id;
                  return (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => selectParent(c)}
                      className={`px-3.5 py-2 rounded-2xl text-sm border flex items-center gap-2 transition ${
                        active
                          ? 'bg-white text-zinc-950 border-white font-semibold shadow-md'
                          : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      <span>{c.icon}</span>
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>

              {subCategories.length > 0 && (
                <div className="pt-3 border-t border-white/[0.06] space-y-2">
                  <p className="text-xs text-zinc-400">Подкатегория</p>
                  <div className="flex flex-wrap gap-2">
                    {subCategories.map((sc) => {
                      const active = categoryId === sc.id;
                      return (
                        <button
                          type="button"
                          key={sc.id}
                          onClick={() => setCategoryId(sc.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                            active
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {sc.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ДЯСНА КОЛОНА: СМЕТКИ, ТАГОВЕ, ДАТА И БУТОНИ */}
        <div className="lg:col-span-5 space-y-5">
          {/* Сметки */}
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
            <h2 className="text-sm font-semibold text-white">
              {txType === 'transfer' ? 'От сметка' : 'Сметка'}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {accounts.map((a) => {
                const active = accountId === a.id;
                return (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => setAccountId(a.id)}
                    className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition ${
                      active
                        ? 'bg-sky-500/15 border-sky-400/60 text-white'
                        : 'bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:bg-white/[0.05]'
                    }`}
                  >
                    {accountIcon(a.account_type)}
                    <span className="text-xs font-medium truncate">{a.name}</span>
                  </button>
                );
              })}
            </div>

            {txType === 'transfer' && (
              <div className="pt-3 border-t border-white/[0.06] space-y-3">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Към сметка</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {accounts.map((a) => {
                    const active = toAccountId === a.id;
                    return (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() => setToAccountId(a.id)}
                        className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-400/60 text-white'
                            : 'bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:bg-white/[0.05]'
                        }`}
                      >
                        {accountIcon(a.account_type)}
                        <span className="text-xs font-medium truncate">{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Тагове / Проекти (#Майорка2027, #КолаЛъчо...) */}
          {txType !== 'transfer' && (
            <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
              <div className="flex items-center gap-2">
                <TagIcon className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-semibold text-white">Тагове и проекти</h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => {
                  const active = selectedTags.includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() =>
                        setSelectedTags((prev) =>
                          active ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs border transition ${
                        active
                          ? 'bg-violet-500/25 border-violet-400 text-violet-200 font-medium'
                          : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      #{t.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  placeholder="Нов таг (напр. Майорка2027)"
                  value={newTagName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  onChange={(e) => setNewTagName(e.target.value)}
                  className="flex-1 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-violet-400/60"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  className="px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white transition"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Дата и Възстановяване */}
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Calendar className="w-4 h-4" />
                <span>Дата и час</span>
              </div>
              <input
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-1.5 text-xs text-zinc-200 outline-none"
              />
            </div>

            {txType === 'expense' && (
              <label className="flex items-center justify-between pt-2 border-t border-white/[0.06] cursor-pointer">
                <span className="flex items-center gap-2 text-xs text-zinc-300">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  Възстановяване към категория (минус разход)
                </span>
                <input
                  type="checkbox"
                  checked={isRefund}
                  onChange={(e) => setIsRefund(e.target.checked)}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>
            )}
          </div>

          {/* Бутони за запис */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition"
            >
              {saving ? 'Записване...' : 'Запази'}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => saveTransaction(true)}
              className="w-full py-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-white font-semibold text-sm disabled:opacity-50 transition"
            >
              Запази и нов
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
