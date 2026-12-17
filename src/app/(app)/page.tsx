'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowUpRight,
  ArrowDownRight,
  CreditCard,
  Banknote,
  Ticket,
  TrendingUp,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { createClient } from '@/lib/supabase/client';
import { Account, Category, fmtEur } from '@/lib/types';

const BG_MONTHS_SHORT = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

interface TxRow {
  id: string;
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  account_id: string;
  note: string | null;
  is_refund: boolean;
}

interface RecentTx extends TxRow {
  transaction_tags?: { tags: { id: string; name: string; color: string } | null }[];
}

export default function DashboardPage() {
  const supabase = useMemo(() => createClient(), []);
  const [monthDate, setMonthDate] = useState<Date | null>(null);
  const [includeInvestments, setIncludeInvestments] = useState(true);
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);
  const [hoveredCatId, setHoveredCatId] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [windowTxs, setWindowTxs] = useState<TxRow[]>([]);
  const [recentTxs, setRecentTxs] = useState<RecentTx[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const now = new Date();
    setMonthDate(new Date(now.getFullYear(), now.getMonth(), 1));
  }, []);

  useEffect(() => {
    if (!monthDate) return;
    let active = true;

    async function load() {
      setLoading(true);
      const y = monthDate!.getFullYear();
      const m = monthDate!.getMonth();

      const start6m = new Date(y, m - 5, 1).toISOString();
      const startMonth = new Date(y, m, 1).toISOString();
      const endMonth = new Date(y, m + 1, 1).toISOString();

      const [accRes, catRes, txRes, recentRes] = await Promise.all([
        supabase.from('account_balances').select('*').eq('is_archived', false),
        supabase.from('categories').select('*'),
        supabase
          .from('transactions')
          .select('id, occurred_at, type, amount_eur, category_id, account_id, note, is_refund')
          .gte('occurred_at', start6m)
          .lt('occurred_at', endMonth)
          .in('type', ['expense', 'income'])
          .limit(5000),
        supabase
          .from('transactions')
          .select(
            'id, occurred_at, type, amount_eur, category_id, account_id, note, is_refund, transaction_tags(tags(id, name, color))'
          )
          .gte('occurred_at', startMonth)
          .lt('occurred_at', endMonth)
          .in('type', ['expense', 'income'])
          .order('occurred_at', { ascending: false })
          .limit(7),
      ]);

      if (!active) return;
      if (accRes.data) setAccounts(accRes.data as Account[]);
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (txRes.data) setWindowTxs(txRes.data as TxRow[]);
      if (recentRes.data) setRecentTxs(recentRes.data as unknown as RecentTx[]);
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [monthDate, supabase]);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const analytics = useMemo(() => {
    if (!monthDate) {
      return {
        income: 0,
        expense: 0,
        prevExpense: 0,
        investments: 0,
        catBreakdown: [],
        sixMonthData: [],
      };
    }

    const curKey = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1);
    const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    const monthBuckets = new Map<string, { label: string; income: number; expense: number }>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(monthDate.getFullYear(), monthDate.getMonth() - i, 1);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthBuckets.set(k, { label: BG_MONTHS_SHORT[d.getMonth()], income: 0, expense: 0 });
    }

    let income = 0;
    let expense = 0;
    let prevExpense = 0;
    let investments = 0;

    const byParent = new Map<
      string,
      {
        id: string;
        name: string;
        icon: string;
        color: string;
        value: number;
        subs: Map<string, { id: string; name: string; value: number }>;
      }
    >();

    for (const t of windowTxs) {
      const d = new Date(t.occurred_at);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const amt = Number(t.amount_eur);
      const bucket = monthBuckets.get(k);

      if (t.type === 'income') {
        if (bucket) bucket.income += amt;
        if (k === curKey) income += amt;
        continue;
      }

      const cat = t.category_id ? catById.get(t.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      const isInv = Boolean(cat?.is_investment || parent?.is_investment);

      if (k === curKey && isInv) investments += amt;
      if (isInv && !includeInvestments) continue;

      if (bucket) bucket.expense += amt;
      if (k === prevKey) prevExpense += amt;

      if (k === curKey) {
        expense += amt;
        const pId = parent?.id ?? 'uncat';
        const existing = byParent.get(pId) ?? {
          id: pId,
          name: parent?.name ?? 'Без категория',
          icon: parent?.icon ?? '📁',
          color: parent?.color ?? '#64748b',
          value: 0,
          subs: new Map(),
        };
        existing.value += amt;

        if (cat && cat.parent_id) {
          const sub = existing.subs.get(cat.id) ?? { id: cat.id, name: cat.name, value: 0 };
          sub.value += amt;
          existing.subs.set(cat.id, sub);
        }
        byParent.set(pId, existing);
      }
    }

    const catBreakdown = Array.from(byParent.values())
      .filter((x) => x.value > 0)
      .map((x) => ({
        ...x,
        subList: Array.from(x.subs.values())
          .filter((s) => s.value !== 0)
          .sort((a, b) => b.value - a.value),
      }))
      .sort((a, b) => b.value - a.value);

    const sixMonthData = Array.from(monthBuckets.values()).map((b) => ({
      ...b,
      income: Math.round(b.income),
      expense: Math.round(b.expense),
    }));

    return { income, expense, prevExpense, investments, catBreakdown, sixMonthData };
  }, [windowTxs, monthDate, catById, includeInvestments]);

  const hoveredItem = analytics.catBreakdown.find((c) => c.id === hoveredCatId) ?? null;
  const totalBalance = accounts.reduce((s, a) => s + Number(a.current_balance ?? 0), 0);
  const netFlow = analytics.income - analytics.expense;
  const spendRatio = analytics.income > 0 ? Math.min(100, Math.round((analytics.expense / analytics.income) * 100)) : 0;
  const momDelta =
    analytics.prevExpense > 0
      ? Math.round(((analytics.expense - analytics.prevExpense) / analytics.prevExpense) * 100)
      : null;

  const monthLabel = monthDate
    ? monthDate.toLocaleDateString('bg-BG', { month: 'long', year: 'numeric' })
    : 'Зареждане...';

  function shiftMonth(delta: number) {
    setMonthDate((prev) => (prev ? new Date(prev.getFullYear(), prev.getMonth() + delta, 1) : null));
    setExpandedCatId(null);
    setHoveredCatId(null);
  }

  function accountIcon(type: string) {
    if (type === 'cash') return <Banknote className="w-4 h-4 text-emerald-400" />;
    if (type === 'voucher') return <Ticket className="w-4 h-4 text-amber-400" />;
    return <CreditCard className="w-4 h-4 text-sky-400" />;
  }

  return (
    <div className="space-y-6">
      {/* HEADER + МЕСЕЧЕН СЕЛЕКТОР */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Финансов преглед</h1>
          <p className="text-sm text-zinc-400">Реален паричен поток и наличности в EUR</p>
        </div>

        <div className="flex items-center gap-1 self-start sm:self-auto bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1 backdrop-blur-md">
          <button
            onClick={() => shiftMonth(-1)}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 text-sm font-semibold capitalize text-white min-w-[145px] text-center">
            {monthLabel}
          </span>
          <button
            onClick={() => shiftMonth(1)}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* HERO ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#131826] via-[#0e121d] to-[#0a0d14] border border-white/[0.08] p-6 shadow-xl">
          <div className="pointer-events-none absolute -right-12 -top-12 w-40 h-40 rounded-full bg-emerald-500/10 blur-2xl" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Обща наличност
            </span>
            <Link
              href="/add"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 rounded-full transition"
            >
              <Plus className="w-3.5 h-3.5" /> Запис
            </Link>
          </div>

          <p className="mt-2 text-4xl font-bold tracking-tight text-white tabular-nums">
            {fmtEur(totalBalance)}
          </p>

          <div className="mt-5 grid grid-cols-2 gap-2.5">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="rounded-2xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400 truncate">{acc.name}</span>
                  {accountIcon(acc.account_type)}
                </div>
                <p className="mt-1.5 text-sm font-semibold text-white tabular-nums">
                  {fmtEur(Number(acc.current_balance ?? 0))}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 flex flex-col justify-between gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/15 p-4">
              <div className="flex items-center justify-between text-emerald-400">
                <span className="text-xs font-medium">Приходи</span>
                <ArrowUpRight className="w-4 h-4" />
              </div>
              <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                {fmtEur(analytics.income)}
              </p>
            </div>

            <div className="rounded-2xl bg-rose-500/[0.06] border border-rose-500/15 p-4">
              <div className="flex items-center justify-between text-rose-400">
                <span className="text-xs font-medium">Разходи</span>
                <ArrowDownRight className="w-4 h-4" />
              </div>
              <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                {fmtEur(analytics.expense)}
              </p>
              {momDelta !== null && (
                <p className="mt-1 text-[11px] text-zinc-400">
                  <span className={momDelta > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                    {momDelta > 0 ? `+${momDelta}%` : `${momDelta}%`}
                  </span>{' '}
                  спрямо миналия месец
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4">
              <div className="flex items-center justify-between text-sky-400">
                <span className="text-xs font-medium">Нето поток</span>
                <TrendingUp className="w-4 h-4" />
              </div>
              <p
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  netFlow >= 0 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {netFlow > 0 ? '+' : ''}
                {fmtEur(netFlow)}
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">
                Инвестиции: <span className="text-emerald-400 font-medium">{fmtEur(analytics.investments)}</span>
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
              <span className="text-zinc-400">
                Изразходвани <strong className="text-white">{spendRatio}%</strong> от приходите за месеца
              </span>
              <button
                type="button"
                onClick={() => setIncludeInvestments((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs transition ${
                  includeInvestments
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                {includeInvestments ? 'Инвестиции: включени' : 'Инвестиции: скрити'}
              </button>
            </div>

            <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  spendRatio >= 100
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                    : 'bg-gradient-to-r from-emerald-400 to-teal-400'
                }`}
                style={{ width: `${spendRatio}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* MAIN BENTO ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Разпределение по категории (БЕЗ СКРОЛБАРИ, пълен списък) */}
        <div className="lg:col-span-7 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Разходи по категории</h2>
              <p className="text-xs text-zinc-400">Посочи за фокус • Кликни за подкатегории</p>
            </div>
            <span className="text-xs text-zinc-500">{analytics.catBreakdown.length} категории</span>
          </div>

          {loading ? (
            <div className="space-y-3 py-8 animate-pulse">
              <div className="h-40 rounded-2xl bg-white/[0.04]" />
              <div className="h-10 rounded-xl bg-white/[0.04]" />
              <div className="h-10 rounded-xl bg-white/[0.04]" />
            </div>
          ) : analytics.catBreakdown.length === 0 ? (
            <p className="text-center text-zinc-500 py-14 text-sm">Няма разходи за този месец.</p>
          ) : (
            <div className="space-y-5">
              {/* Donut отгоре с интерактивен център */}
              <div className="h-52 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.catBreakdown}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={64}
                      outerRadius={92}
                      paddingAngle={2.5}
                      stroke="none"
                      onMouseEnter={(_, idx) => setHoveredCatId(analytics.catBreakdown[idx]?.id ?? null)}
                      onMouseLeave={() => setHoveredCatId(null)}
                    >
                      {analytics.catBreakdown.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={entry.color}
                          opacity={hoveredCatId && hoveredCatId !== entry.id ? 0.3 : 1}
                          className="transition-opacity duration-200 cursor-pointer"
                        />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  {hoveredItem ? (
                    <>
                      <span className="text-xs text-zinc-400 truncate max-w-[120px]">
                        {hoveredItem.icon} {hoveredItem.name}
                      </span>
                      <span className="text-lg font-bold text-white tabular-nums">
                        {fmtEur(hoveredItem.value)}
                      </span>
                      <span className="text-[11px] font-medium" style={{ color: hoveredItem.color }}>
                        {analytics.expense > 0 ? Math.round((hoveredItem.value / analytics.expense) * 100) : 0}%
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-[11px] text-zinc-400">Общо разходи</span>
                      <span className="text-lg font-bold text-white tabular-nums">
                        {fmtEur(analytics.expense)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Чист пълен списък без скролбар и без рязане на текст */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {analytics.catBreakdown.map((item) => {
                  const pct = analytics.expense > 0 ? Math.round((item.value / analytics.expense) * 100) : 0;
                  const hasSubs = item.subList.length > 0;
                  const isOpen = expandedCatId === item.id;
                  const isHovered = hoveredCatId === item.id;

                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() => setHoveredCatId(item.id)}
                      onMouseLeave={() => setHoveredCatId(null)}
                      className={`rounded-2xl border overflow-hidden transition ${
                        isHovered
                          ? 'bg-white/[0.06] border-white/[0.14]'
                          : 'bg-white/[0.02] border-white/[0.05]'
                      } ${isOpen ? 'sm:col-span-2' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => hasSubs && setExpandedCatId(isOpen ? null : item.id)}
                        className={`w-full p-3 text-left ${hasSubs ? 'cursor-pointer' : 'cursor-default'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-sm shrink-0"
                              style={{ backgroundColor: `${item.color}22` }}
                            >
                              {item.icon}
                            </span>
                            <span className="text-sm font-medium text-zinc-100 truncate">
                              {item.name}
                            </span>
                            {hasSubs && (
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${
                                  isOpen ? 'rotate-180' : ''
                                }`}
                              />
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-sm font-semibold text-white tabular-nums">
                              {fmtEur(item.value)}
                            </span>
                            <span className="ml-1.5 text-[11px] text-zinc-400 tabular-nums">{pct}%</span>
                          </div>
                        </div>

                        <div className="mt-2 h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{ width: `${Math.max(pct, 3)}%`, backgroundColor: item.color }}
                          />
                        </div>
                      </button>

                      {isOpen && hasSubs && (
                        <div className="px-4 pb-3 pt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 border-t border-white/[0.06] bg-black/25">
                          {item.subList.map((sub) => (
                            <div key={sub.id} className="flex justify-between text-xs text-zinc-300 px-2 py-1 rounded-lg bg-white/[0.03]">
                              <span>↳ {sub.name}</span>
                              <span className="font-semibold tabular-nums text-white">{fmtEur(sub.value)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Дясна колона: 6-месечен тренд + Последни записи */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-white">6-месечен тренд</h2>
              <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" /> Приходи
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-400" /> Разходи
                </span>
              </div>
            </div>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.sixMonthData} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis hide />
                  <Tooltip
                    formatter={(v) => fmtEur(Number(v ?? 0))}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#12151f',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 14,
                    }}
                  />
                  <Bar dataKey="income" name="Приходи" fill="#34d399" radius={[6, 6, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="expense" name="Разходи" fill="#fb7185" radius={[6, 6, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-white">Последни записи</h2>
              <Link href="/transactions" className="text-xs text-emerald-400 hover:underline">
                Виж всички →
              </Link>
            </div>

            {recentTxs.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">Няма записи за месеца.</p>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {recentTxs.map((tx) => {
                  const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
                  const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
                  const acc = accById.get(tx.account_id);
                  const txTags = (tx.transaction_tags ?? [])
                    .map((x) => x.tags)
                    .filter((t): t is { id: string; name: string; color: string } => Boolean(t));

                  return (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-sm shrink-0"
                          style={{ backgroundColor: `${parent?.color ?? '#64748b'}22` }}
                        >
                          {parent?.icon ?? '💳'}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-zinc-100 truncate">
                            {tx.note || cat?.name || 'Транзакция'}
                          </p>
                          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 flex-wrap">
                            <span>{cat?.name}</span>
                            <span>•</span>
                            <span>{acc?.name}</span>
                            {txTags.map((tg) => (
                              <span
                                key={tg.id}
                                className="px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300"
                              >
                                #{tg.name}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-sm font-semibold tabular-nums shrink-0 ${
                          tx.type === 'income' || tx.amount_eur < 0 ? 'text-emerald-400' : 'text-zinc-100'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : tx.amount_eur < 0 ? '+' : '-'}
                        {fmtEur(Math.abs(Number(tx.amount_eur)))}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
