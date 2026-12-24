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
  Pencil,
  Check,
  SlidersHorizontal,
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
import {
  Account,
  CashflowPlan,
  Category,
  CategoryBudget,
  RecurringOccurrence,
  RecurringRule,
  fmtEur,
} from '@/lib/types';
import BalanceEditModal from '@/components/BalanceEditModal';

const BG_MONTHS_SHORT = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

type PeriodMode = 'month' | 'ytd';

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

function getPeriodBounds(anchor: Date, mode: PeriodMode) {
  const y = anchor.getFullYear();
  const m = anchor.getMonth();

  if (mode === 'month') {
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 1);
    const prevStart = new Date(y, m - 1, 1);
    const prevEnd = start;
    const label = start
      .toLocaleDateString('bg-BG', { month: 'long', year: 'numeric' })
      .replace(/\s*г\.?$/i, '');
    return { start, end, prevStart, prevEnd, label, compareText: 'спрямо предх. месец' };
  }

  // YTD / Година
  const start = new Date(y, 0, 1);
  const end = new Date(y + 1, 0, 1);
  const prevStart = new Date(y - 1, 0, 1);
  const prevEnd = start;
  return {
    start,
    end,
    prevStart,
    prevEnd,
    label: `${y} (YTD)`,
    compareText: `спрямо ${y - 1} г.`,
  };
}

export default function DashboardPage() {
  const supabase = useMemo(() => createClient(), []);
  const [anchorDate, setAnchorDate] = useState<Date | null>(null);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [includeInvestments, setIncludeInvestments] = useState(true);
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);
  const [hoveredCatId, setHoveredCatId] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<CategoryBudget[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [recurringOccurrences, setRecurringOccurrences] = useState<RecurringOccurrence[]>([]);
  const [monthPlans, setMonthPlans] = useState<CashflowPlan[]>([]);
  const [periodTxs, setPeriodTxs] = useState<TxRow[]>([]);
  const [prevPeriodTxs, setPrevPeriodTxs] = useState<TxRow[]>([]);
  const [trendTxs, setTrendTxs] = useState<TxRow[]>([]);
  const [recentTxs, setRecentTxs] = useState<RecentTx[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    setAnchorDate(new Date(now.getFullYear(), now.getMonth(), 1));
  }, []);

  useEffect(() => {
    if (!anchorDate) return;
    let active = true;

    async function fetchAllInRange(startIso: string, endIso: string): Promise<TxRow[]> {
      const all: TxRow[] = [];
      const PAGE = 1000;
      let from = 0;

      while (true) {
        const { data, error } = await supabase
          .from('transactions')
          .select('id, occurred_at, type, amount_eur, category_id, account_id, note, is_refund')
          .gte('occurred_at', startIso)
          .lt('occurred_at', endIso)
          .in('type', ['expense', 'income'])
          .order('occurred_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, from + PAGE - 1);

        if (error || !data) break;
        all.push(...(data as TxRow[]));
        if (data.length < PAGE) break;
        from += PAGE;
      }
      return all;
    }

    async function load() {
      setLoading(true);
      const bounds = getPeriodBounds(anchorDate!, periodMode);

      // Тренд диапазон: 6 месеца при Месец/Тримесечие, 12 месеца при YTD
      const trendStart =
        periodMode === 'ytd'
          ? new Date(anchorDate!.getFullYear(), 0, 1)
          : new Date(bounds.end.getFullYear(), bounds.end.getMonth() - 6, 1);

      const ym = `${anchorDate!.getFullYear()}-${String(anchorDate!.getMonth() + 1).padStart(2, '0')}`;
      const [accRes, catRes, budRes, rulesRes, occRes, plansRes, curData, prevData, trendData, recentRes] =
        await Promise.all([
          supabase.from('account_balances').select('*').eq('is_archived', false).order('name'),
          supabase.from('categories').select('*'),
          supabase.from('category_budgets').select('*').in('year_month', ['DEFAULT', ym]),
          supabase.from('recurring_rules').select('*').eq('is_active', true).eq('type', 'expense'),
          supabase.from('recurring_occurrences').select('*').eq('year_month', ym),
          supabase.from('cashflow_plans').select('*').eq('year_month', ym).eq('type', 'expense'),
          fetchAllInRange(bounds.start.toISOString(), bounds.end.toISOString()),
          fetchAllInRange(bounds.prevStart.toISOString(), bounds.prevEnd.toISOString()),
          periodMode === 'ytd'
            ? Promise.resolve<TxRow[] | null>(null)
            : fetchAllInRange(trendStart.toISOString(), bounds.end.toISOString()),
          supabase
            .from('transactions')
            .select(
              'id, occurred_at, type, amount_eur, category_id, account_id, note, is_refund, transaction_tags(tags(id, name, color))'
            )
            .gte('occurred_at', bounds.start.toISOString())
            .lt('occurred_at', bounds.end.toISOString())
            .in('type', ['expense', 'income'])
            .order('occurred_at', { ascending: false })
            .limit(8),
        ]);

      if (!active) return;
      if (accRes.data) setAccounts(accRes.data as Account[]);
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (budRes.data) setBudgets(budRes.data as CategoryBudget[]);
      if (rulesRes.data) setRecurringRules(rulesRes.data as RecurringRule[]);
      if (occRes.data) setRecurringOccurrences(occRes.data as RecurringOccurrence[]);
      if (plansRes.data) setMonthPlans(plansRes.data as CashflowPlan[]);
      setPeriodTxs(curData);
      setPrevPeriodTxs(prevData);
      setTrendTxs(periodMode === 'ytd' ? curData : trendData ?? []);
      if (recentRes.data) setRecentTxs(recentRes.data as unknown as RecentTx[]);
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [anchorDate, periodMode, reloadKey, supabase]);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const bounds = useMemo(
    () => (anchorDate ? getPeriodBounds(anchorDate, periodMode) : null),
    [anchorDate, periodMode]
  );

  // Планиран бюджет по родителска категория:
  // 1) category_budgets (променливи лимити DEFAULT + override за месеца)
  // 2) recurring_rules / recurring_occurrences (ипотеки, кредити, лизинг, фиксирани)
  // 3) cashflow_plans (еднократни планирани разходи за месеца)
  const budgetByParent = useMemo(() => {
    const map = new Map<string, number>();
    if (!anchorDate || periodMode !== 'month') return map;
    const y = anchorDate.getFullYear();
    const m = anchorDate.getMonth();
    const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
    const monthStartStr = `${ym}-01`;
    const lastDay = new Date(y, m + 1, 0).getDate();
    const monthEndStr = `${ym}-${String(lastDay).padStart(2, '0')}`;

    const defaults = new Map<string, number>();
    const monthOvs = new Map<string, number>();

    for (const b of budgets) {
      const cat = catById.get(b.category_id);
      const pId = cat?.parent_id ?? b.category_id;
      const target = b.year_month === ym ? monthOvs : defaults;
      target.set(pId, (target.get(pId) ?? 0) + Number(b.limit_eur));
    }
    for (const [k, v] of defaults) map.set(k, v);
    for (const [k, v] of monthOvs) map.set(k, v);

    const occByRule = new Map<string, RecurringOccurrence>();
    for (const occ of recurringOccurrences) {
      occByRule.set(occ.recurring_rule_id, occ);
    }

    for (const r of recurringRules) {
      if (!r.category_id) continue;
      if (r.start_date && r.start_date > monthEndStr) continue;
      if (r.end_date && r.end_date < monthStartStr) continue;
      const occ = occByRule.get(r.id);
      if (occ && occ.status === 'skipped') continue;

      const amt = occ ? Number(occ.expected_amount) : Number(r.amount_eur);
      if (!amt || amt <= 0) continue;

      const cat = catById.get(r.category_id);
      const pId = cat?.parent_id ?? r.category_id;
      map.set(pId, (map.get(pId) ?? 0) + amt);
    }

    for (const p of monthPlans) {
      if (!p.category_id || p.status === 'skipped') continue;
      const amt = Number(p.amount_eur);
      if (!amt || amt <= 0) continue;
      const cat = catById.get(p.category_id);
      const pId = cat?.parent_id ?? p.category_id;
      map.set(pId, (map.get(pId) ?? 0) + amt);
    }

    return map;
  }, [budgets, recurringRules, recurringOccurrences, monthPlans, catById, anchorDate, periodMode]);

  const analytics = useMemo(() => {
    if (!anchorDate || !bounds) {
      return {
        income: 0,
        expense: 0,
        prevExpense: 0,
        investments: 0,
        catBreakdown: [],
        trendData: [],
      };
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

    for (const t of periodTxs) {
      const amt = Number(t.amount_eur);
      if (t.type === 'income') {
        income += amt;
        continue;
      }

      const cat = t.category_id ? catById.get(t.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      const isInv = Boolean(cat?.is_investment || parent?.is_investment);

      if (isInv) investments += amt;
      if (isInv && !includeInvestments) continue;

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

    for (const t of prevPeriodTxs) {
      if (t.type !== 'expense') continue;
      const cat = t.category_id ? catById.get(t.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      const isInv = Boolean(cat?.is_investment || parent?.is_investment);
      if (isInv && !includeInvestments) continue;
      prevExpense += Number(t.amount_eur);
    }

    // Тренд по месеци (6 месеца или 12 месеца при YTD)
    const monthBuckets = new Map<string, { label: string; income: number; expense: number }>();
    if (periodMode === 'ytd') {
      const y = anchorDate.getFullYear();
      for (let m = 0; m < 12; m++) {
        const k = `${y}-${String(m + 1).padStart(2, '0')}`;
        monthBuckets.set(k, { label: BG_MONTHS_SHORT[m], income: 0, expense: 0 });
      }
    } else {
      for (let i = 6; i >= 1; i--) {
        const d = new Date(bounds.end.getFullYear(), bounds.end.getMonth() - i, 1);
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthBuckets.set(k, { label: BG_MONTHS_SHORT[d.getMonth()], income: 0, expense: 0 });
      }
    }

    for (const t of trendTxs) {
      const d = new Date(t.occurred_at);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = monthBuckets.get(k);
      if (!bucket) continue;

      const amt = Number(t.amount_eur);
      if (t.type === 'income') {
        bucket.income += amt;
      } else {
        const cat = t.category_id ? catById.get(t.category_id) : undefined;
        const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
        const isInv = Boolean(cat?.is_investment || parent?.is_investment);
        if (isInv && !includeInvestments) continue;
        bucket.expense += amt;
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

    const trendData = Array.from(monthBuckets.values()).map((b) => ({
      ...b,
      income: Math.round(b.income),
      expense: Math.round(b.expense),
    }));

    return { income, expense, prevExpense, investments, catBreakdown, trendData };
  }, [periodTxs, prevPeriodTxs, trendTxs, anchorDate, bounds, periodMode, catById, includeInvestments]);

  const hoveredItem = analytics.catBreakdown.find((c) => c.id === hoveredCatId) ?? null;
  const totalBalance = accounts.reduce((s, a) => s + Number(a.current_balance ?? 0), 0);
  const netFlow = analytics.income - analytics.expense;
  const spendRatio =
    analytics.income > 0
      ? Math.round((analytics.expense / analytics.income) * 100)
      : analytics.expense > 0
        ? 100
        : 0;
  const isOverBudget = analytics.expense > analytics.income;
  const spendBarWidth = Math.min(100, Math.max(0, spendRatio));
  const momDelta =
    analytics.prevExpense > 0
      ? Math.round(((analytics.expense - analytics.prevExpense) / analytics.prevExpense) * 100)
      : null;

  function shiftPeriod(delta: number) {
    setAnchorDate((prev) => {
      if (!prev) return null;
      if (periodMode === 'month') return new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
      return new Date(prev.getFullYear() + delta, prev.getMonth(), 1);
    });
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
      {/* HEADER + ПЕРИОД СЕЛЕКТОР (МЕСЕЦ / YTD) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-white">Финансов преглед</h1>
            {toast && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">
                <Check className="w-3.5 h-3.5" /> {toast}
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-400">Реален паричен поток и наличности в EUR</p>
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-2 w-full lg:w-auto min-w-0">
          <div className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1 shrink-0">
            {(
              [
                { id: 'month', label: 'Месец' },
                { id: 'ytd', label: 'Година (YTD)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPeriodMode(opt.id);
                  setExpandedCatId(null);
                }}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition ${
                  periodMode === opt.id ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-0.5 bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1 backdrop-blur-md flex-1 lg:flex-initial min-w-0">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              className="p-1.5 sm:p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-1.5 sm:px-3 text-xs sm:text-sm font-semibold capitalize text-white text-center truncate sm:min-w-[130px]">
              {bounds?.label ?? 'Зареждане...'}
            </span>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              className="p-1.5 sm:p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* HERO ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="bf-hero-card lg:col-span-5 relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#131826] via-[#0e121d] to-[#0a0d14] border border-white/[0.08] p-6 shadow-xl">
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
              <button
                type="button"
                key={acc.id}
                onClick={() => setEditingAccount(acc)}
                title="Кликни за корекция или зануляване на салдо"
                className="text-left group rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] hover:border-white/[0.14] px-3.5 py-2.5 flex flex-col justify-between transition"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs text-zinc-400 truncate flex items-center gap-1">
                    {acc.name}
                    <Pencil className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 text-emerald-400 transition" />
                  </span>
                  {accountIcon(acc.account_type)}
                </div>
                <p className="mt-1.5 text-sm font-semibold text-white tabular-nums">
                  {fmtEur(Number(acc.current_balance ?? 0))}
                </p>
              </button>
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
                  {bounds?.compareText}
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
                Инвестиции:{' '}
                <span className="text-emerald-400 font-medium">{fmtEur(analytics.investments)}</span>
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
              <span className="text-zinc-400">
                Изразходвани{' '}
                <strong className={isOverBudget ? 'text-rose-400 font-bold' : 'text-white'}>
                  {spendRatio}%
                </strong>{' '}
                от приходите за периода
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
                <SlidersHorizontal className="w-3 h-3" />
                {includeInvestments ? 'Инвестиции: включени' : 'Инвестиции: скрити'}
              </button>
            </div>

            <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isOverBudget
                    ? 'bg-gradient-to-r from-rose-600 to-red-500'
                    : spendRatio >= 90
                      ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                      : 'bg-gradient-to-r from-emerald-400 to-teal-400'
                }`}
                style={{ width: `${spendBarWidth}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* MAIN BENTO ROW: БАЛАНСИРАНА ВИСОЧИНА (items-stretch) + ГОЛЯМ DONUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Разпределение по категории */}
        <div className="lg:col-span-7 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Разходи по категории</h2>
              <p className="text-xs text-zinc-400">Посочи за фокус • Кликни за подкатегории</p>
            </div>
            <span className="text-xs text-zinc-500">{analytics.catBreakdown.length} категории</span>
          </div>

          {loading ? (
            <div className="space-y-3 py-10 animate-pulse flex-1">
              <div className="h-56 rounded-2xl bg-white/[0.04]" />
              <div className="h-12 rounded-xl bg-white/[0.04]" />
              <div className="h-12 rounded-xl bg-white/[0.04]" />
            </div>
          ) : analytics.catBreakdown.length === 0 ? (
            <p className="text-center text-zinc-500 py-20 text-sm flex-1">
              Няма разходи за избрания период.
            </p>
          ) : (
            <div className="space-y-6 flex-1 flex flex-col justify-between">
              {/* По-голям и балансиран Donut */}
              <div className="h-64 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.catBreakdown}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={76}
                      outerRadius={112}
                      paddingAngle={2.5}
                      stroke="none"
                      onMouseEnter={(_, idx) => setHoveredCatId(analytics.catBreakdown[idx]?.id ?? null)}
                      onMouseLeave={() => setHoveredCatId(null)}
                    >
                      {analytics.catBreakdown.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={entry.color}
                          opacity={hoveredCatId && hoveredCatId !== entry.id ? 0.28 : 1}
                          className="transition-opacity duration-200 cursor-pointer"
                        />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-8">
                  {hoveredItem ? (
                    <>
                      <span className="text-xs text-zinc-400 max-w-[140px] truncate">
                        {hoveredItem.icon} {hoveredItem.name}
                      </span>
                      <span className="text-xl font-bold text-white tabular-nums mt-0.5">
                        {fmtEur(hoveredItem.value)}
                      </span>
                      <span className="text-xs font-semibold" style={{ color: hoveredItem.color }}>
                        {analytics.expense > 0
                          ? Math.round((hoveredItem.value / analytics.expense) * 100)
                          : 0}
                        %
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-xs text-zinc-400">Общо разходи</span>
                      <span className="text-xl font-bold text-white tabular-nums mt-0.5">
                        {fmtEur(analytics.expense)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Списък под Donut-а: прогрес спрямо планирания бюджет */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {analytics.catBreakdown.map((item) => {
                  const sharePct =
                    analytics.expense > 0 ? Math.round((item.value / analytics.expense) * 100) : 0;
                  const limitEur = budgetByParent.get(item.id) ?? 0;
                  const hasLimit = limitEur > 0;
                  const budgetPct = hasLimit ? Math.round((item.value / limitEur) * 100) : sharePct;
                  const isOverLimit = hasLimit && item.value > limitEur;
                  const barWidth = isOverLimit ? 100 : Math.min(100, Math.max(budgetPct, 3));
                  const hasSubs = item.subList.length > 0;
                  const isOpen = expandedCatId === item.id;
                  const isHovered = hoveredCatId === item.id;

                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() => setHoveredCatId(item.id)}
                      onMouseLeave={() => setHoveredCatId(null)}
                      className={`rounded-2xl border overflow-hidden transition ${
                        isOverLimit
                          ? 'bg-rose-500/[0.06] border-rose-500/35'
                          : isHovered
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
                              style={{ backgroundColor: `${isOverLimit ? '#f43f5e' : item.color}22` }}
                            >
                              {item.icon}
                            </span>
                            <span className="text-xs sm:text-sm font-medium text-zinc-100 leading-tight truncate">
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
                            <span className="text-xs sm:text-sm font-semibold text-white tabular-nums">
                              {fmtEur(item.value)}
                            </span>
                            {hasLimit ? (
                              <span
                                className={`ml-1.5 text-[11px] font-semibold tabular-nums ${
                                  isOverLimit ? 'text-rose-400' : 'text-zinc-400'
                                }`}
                              >
                                {budgetPct}%
                              </span>
                            ) : (
                              <span className="ml-1.5 text-[11px] text-zinc-400 tabular-nums">
                                {sharePct}%
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-2 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${barWidth}%`,
                              backgroundColor: isOverLimit ? '#f43f5e' : item.color,
                            }}
                          />
                        </div>

                        {hasLimit && (
                          <div className="mt-1 flex items-center justify-between text-[10px] tabular-nums">
                            <span className={isOverLimit ? 'text-rose-400 font-semibold' : 'text-zinc-400'}>
                              {isOverLimit
                                ? `Над бюджет (+${fmtEur(item.value - limitEur)})`
                                : `Остават ${fmtEur(limitEur - item.value)}`}
                            </span>
                            <span className="text-zinc-500">План: {fmtEur(limitEur)}</span>
                          </div>
                        )}
                      </button>

                      {isOpen && hasSubs && (
                        <div className="px-4 pb-3 pt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 border-t border-white/[0.06] bg-black/25">
                          {item.subList.map((sub) => (
                            <div
                              key={sub.id}
                              className="flex justify-between text-xs text-zinc-300 px-2 py-1 rounded-lg bg-white/[0.03]"
                            >
                              <span>↳ {sub.name}</span>
                              <span className="font-semibold tabular-nums text-white">
                                {fmtEur(sub.value)}
                              </span>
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

        {/* Дясна колона: Тренд + Последни записи */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-white">
                {periodMode === 'ytd' ? 'Годишен тренд (12 мес.)' : '6-месечен тренд'}
              </h2>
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
                <BarChart data={analytics.trendData} barGap={3}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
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
                  <Bar dataKey="income" name="Приходи" fill="#34d399" radius={[5, 5, 0, 0]} maxBarSize={16} />
                  <Bar dataKey="expense" name="Разходи" fill="#fb7185" radius={[5, 5, 0, 0]} maxBarSize={16} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 flex-1 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-white">Последни записи</h2>
              <Link href="/transactions" className="text-xs text-emerald-400 hover:underline">
                Виж всички →
              </Link>
            </div>

            {recentTxs.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">Няма записи за периода.</p>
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
                        {tx.type === 'income' || tx.amount_eur < 0 ? '+' : '-'}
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

      {editingAccount && (
        <BalanceEditModal
          account={editingAccount}
          onClose={() => setEditingAccount(null)}
          onSaved={(msg) => {
            setEditingAccount(null);
            setToast(msg);
            setTimeout(() => setToast(null), 3500);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
