'use client';

import { useEffect, useMemo, useState } from 'react';
import { Sparkles, BarChart3, Loader2, TrendingUp, Award } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from 'recharts';
import { createClient } from '@/lib/supabase/client';
import { Category, fmtEur } from '@/lib/types';

const BG_MONTHS_SHORT = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

type CatRangeMode = 'all' | '12m' | 'year';

interface AnalyticTx {
  id: string;
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  note: string | null;
}

interface CatHistoryTx {
  id: string;
  occurred_at: string;
  amount_eur: number;
}

function monthKey(y: number, m: number) {
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

function monthLabel(y: number, m: number, includeYear: boolean) {
  return includeYear ? `${BG_MONTHS_SHORT[m]} ${String(y).slice(-2)}` : BG_MONTHS_SHORT[m];
}

export default function AnalyticsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [year, setYear] = useState<number | null>(null);
  const [nowDate, setNowDate] = useState<{ y: number; m: number } | null>(null);

  const [selectedCatId, setSelectedCatId] = useState('');
  const [catRange, setCatRange] = useState<CatRangeMode>('all');

  const [categories, setCategories] = useState<Category[]>([]);
  const [txs, setTxs] = useState<AnalyticTx[]>([]);
  const [loading, setLoading] = useState(true);

  const [catHistoryTxs, setCatHistoryTxs] = useState<CatHistoryTx[]>([]);
  const [catHistoryLoading, setCatHistoryLoading] = useState(false);

  const [auditText, setAuditText] = useState<string | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  useEffect(() => {
    const now = new Date();
    setYear(now.getFullYear());
    setNowDate({ y: now.getFullYear(), m: now.getMonth() });
  }, []);

  // Зареждане на категории + транзакции за YoY (year - 1 и year) със стабилна пагинация
  useEffect(() => {
    if (!year) return;
    let active = true;

    async function load() {
      setLoading(true);
      const startIso = new Date(year! - 1, 0, 1).toISOString();
      const endIso = new Date(year! + 1, 0, 1).toISOString();

      const catRes = await supabase.from('categories').select('*').order('sort_order');
      if (catRes.data && active) setCategories(catRes.data as Category[]);

      const all: AnalyticTx[] = [];
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from('transactions')
          .select('id, occurred_at, type, amount_eur, category_id, note')
          .gte('occurred_at', startIso)
          .lt('occurred_at', endIso)
          .in('type', ['expense', 'income'])
          .order('occurred_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + 999);
        if (error || !data || data.length === 0) break;
        all.push(...(data as AnalyticTx[]));
        if (data.length < 1000) break;
        from += 1000;
      }

      if (!active) return;
      setTxs(all);
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [year, supabase]);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const { expenseGroups, incomeCats } = useMemo(() => {
    const active = categories.filter((c) => !c.is_archived);
    const expenseParents = active.filter((c) => !c.parent_id && c.type === 'expense');
    const childrenByParent = new Map<string, Category[]>();
    for (const c of active) {
      if (c.parent_id && c.type === 'expense') {
        const list = childrenByParent.get(c.parent_id) ?? [];
        list.push(c);
        childrenByParent.set(c.parent_id, list);
      }
    }
    const groups = expenseParents.map((p) => ({
      parent: p,
      children: childrenByParent.get(p.id) ?? [],
    }));
    const incomes = active.filter((c) => !c.parent_id && c.type === 'income');
    return { expenseGroups: groups, incomeCats: incomes };
  }, [categories]);

  useEffect(() => {
    if (!selectedCatId && expenseGroups.length > 0) {
      setSelectedCatId(expenseGroups[0].parent.id);
    }
  }, [expenseGroups, selectedCatId]);

  // Зареждане на ЦЯЛАТА ИСТОРИЯ само за избраната категория (и подкатегориите ѝ, ако е главна)
  useEffect(() => {
    if (!selectedCatId || categories.length === 0) return;
    let active = true;

    const selectedCat = catById.get(selectedCatId);
    if (!selectedCat) return;

    const targetIds = selectedCat.parent_id
      ? [selectedCat.id]
      : [selectedCat.id, ...categories.filter((c) => c.parent_id === selectedCat.id).map((c) => c.id)];

    const txType = selectedCat.type === 'income' ? 'income' : 'expense';

    async function loadCatHistory() {
      setCatHistoryLoading(true);
      const all: CatHistoryTx[] = [];
      let from = 0;

      while (true) {
        const { data, error } = await supabase
          .from('transactions')
          .select('id, occurred_at, amount_eur')
          .eq('type', txType)
          .in('category_id', targetIds)
          .order('occurred_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + 999);

        if (error || !data || data.length === 0) break;
        all.push(...(data as CatHistoryTx[]));
        if (data.length < 1000) break;
        from += 1000;
      }

      if (!active) return;
      setCatHistoryTxs(all);
      setCatHistoryLoading(false);
    }

    loadCatHistory();
    return () => {
      active = false;
    };
  }, [selectedCatId, categories, catById, supabase]);

  // Годишни данни (YoY, KPI, Топ 10)
  const data = useMemo(() => {
    if (!year) {
      return {
        yoyData: [],
        topNotes: [],
        curIncome: 0,
        curExpense: 0,
        curInvestments: 0,
        prevExpense: 0,
        catTotals: [] as { name: string; cur: number; prev: number }[],
      };
    }

    const yoy = BG_MONTHS_SHORT.map((label) => ({ label, current: 0, previous: 0 }));
    const notesMap = new Map<string, { label: string; total: number; count: number }>();
    const catCurMap = new Map<string, number>();
    const catPrevMap = new Map<string, number>();

    let curIncome = 0;
    let curExpense = 0;
    let curInvestments = 0;
    let prevExpense = 0;

    for (const tx of txs) {
      const d = new Date(tx.occurred_at);
      const y = d.getFullYear();
      const m = d.getMonth();
      const amt = Number(tx.amount_eur);

      if (tx.type === 'income') {
        if (y === year) curIncome += amt;
        continue;
      }

      const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      const pName = parent?.name ?? 'Други';
      const isInv = Boolean(cat?.is_investment || parent?.is_investment);

      if (y === year) {
        curExpense += amt;
        if (isInv) curInvestments += amt;
        yoy[m].current += amt;
        catCurMap.set(pName, (catCurMap.get(pName) ?? 0) + amt);

        const cleanNote = (tx.note ?? '').trim();
        if (cleanNote.length >= 2 && amt > 0) {
          const key = cleanNote.toLowerCase();
          const cur = notesMap.get(key) ?? { label: cleanNote, total: 0, count: 0 };
          cur.total += amt;
          cur.count += 1;
          notesMap.set(key, cur);
        }
      } else if (y === year - 1) {
        prevExpense += amt;
        yoy[m].previous += amt;
        catPrevMap.set(pName, (catPrevMap.get(pName) ?? 0) + amt);
      }
    }

    const allCatNames = Array.from(new Set([...catCurMap.keys(), ...catPrevMap.keys()]));
    const catTotals = allCatNames
      .map((name) => ({
        name,
        cur: Math.round(catCurMap.get(name) ?? 0),
        prev: Math.round(catPrevMap.get(name) ?? 0),
      }))
      .sort((a, b) => b.cur - a.cur);

    const topNotes = Array.from(notesMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);

    return {
      yoyData: yoy.map((x) => ({
        ...x,
        current: Math.round(x.current * 100) / 100,
        previous: Math.round(x.previous * 100) / 100,
      })),
      topNotes,
      curIncome,
      curExpense,
      curInvestments,
      prevExpense,
      catTotals,
    };
  }, [txs, year, catById]);

  // Серия за „Месечен тренд по категория“ (Цялата история / Последни 12 мес. / Само year)
  const catTrendSeries = useMemo(() => {
    if (!year || !nowDate) {
      return {
        points: [] as { key: string; label: string; value: number }[],
        total: 0,
        avg: 0,
        maxPoint: null as { label: string; value: number } | null,
      };
    }

    const byMonth = new Map<string, number>();
    let firstY = nowDate.y;
    let firstM = nowDate.m;
    let lastY = nowDate.y;
    let lastM = nowDate.m;
    let hasAny = false;

    for (const tx of catHistoryTxs) {
      const d = new Date(tx.occurred_at);
      const y = d.getFullYear();
      const m = d.getMonth();
      const k = monthKey(y, m);
      byMonth.set(k, (byMonth.get(k) ?? 0) + Number(tx.amount_eur));

      if (!hasAny) {
        firstY = y;
        firstM = m;
        lastY = y;
        lastM = m;
        hasAny = true;
      } else {
        if (y < firstY || (y === firstY && m < firstM)) {
          firstY = y;
          firstM = m;
        }
        if (y > lastY || (y === lastY && m > lastM)) {
          lastY = y;
          lastM = m;
        }
      }
    }

    const points: { key: string; label: string; value: number }[] = [];

    if (catRange === 'year') {
      for (let m = 0; m < 12; m++) {
        const k = monthKey(year, m);
        const raw = byMonth.get(k) ?? 0;
        points.push({ key: k, label: monthLabel(year, m, false), value: Math.round(raw * 100) / 100 });
      }
    } else if (catRange === '12m') {
      for (let i = 11; i >= 0; i--) {
        const d = new Date(nowDate.y, nowDate.m - i, 1);
        const y = d.getFullYear();
        const m = d.getMonth();
        const k = monthKey(y, m);
        const raw = byMonth.get(k) ?? 0;
        points.push({ key: k, label: monthLabel(y, m, true), value: Math.round(raw * 100) / 100 });
      }
    } else if (hasAny) {
      // От първата транзакция в категорията до по-късния от текущия месец или последната транзакция
      const endY = lastY > nowDate.y || (lastY === nowDate.y && lastM > nowDate.m) ? lastY : nowDate.y;
      const endM = lastY > nowDate.y || (lastY === nowDate.y && lastM > nowDate.m) ? lastM : nowDate.m;
      let y = firstY;
      let m = firstM;
      while (y < endY || (y === endY && m <= endM)) {
        const k = monthKey(y, m);
        const raw = byMonth.get(k) ?? 0;
        points.push({ key: k, label: monthLabel(y, m, true), value: Math.round(raw * 100) / 100 });
        m += 1;
        if (m > 11) {
          m = 0;
          y += 1;
        }
      }
    }

    const total = points.reduce((s, p) => s + p.value, 0);
    const nonZero = points.filter((p) => p.value > 0);
    const avg = nonZero.length > 0 ? total / nonZero.length : 0;
    let maxPoint: { label: string; value: number } | null = null;
    for (const p of points) {
      if (p.value > 0 && (!maxPoint || p.value > maxPoint.value)) {
        maxPoint = { label: p.label, value: p.value };
      }
    }

    return { points, total, avg, maxPoint };
  }, [catHistoryTxs, catRange, year, nowDate]);

  async function runAudit() {
    setAuditLoading(true);
    setAuditText(null);
    try {
      const res = await fetch('/api/ai/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: {
            year,
            totalIncome: Math.round(data.curIncome),
            totalExpense: Math.round(data.curExpense),
            totalInvestments: Math.round(data.curInvestments),
            previousYearExpense: Math.round(data.prevExpense),
            categoriesYoY: data.catTotals,
            topMerchants: data.topNotes.slice(0, 8),
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Грешка');
      setAuditText(json.audit);
    } catch (e) {
      setAuditText(e instanceof Error ? e.message : 'Грешка при AI одит.');
    } finally {
      setAuditLoading(false);
    }
  }

  const savingsRate =
    data.curIncome > 0
      ? Math.round(((data.curIncome - (data.curExpense - data.curInvestments)) / data.curIncome) * 100)
      : 0;

  const selectedCat = selectedCatId ? catById.get(selectedCatId) : undefined;
  const isIncomeSelected = selectedCat?.type === 'income';
  const strokeColor = isIncomeSelected ? '#34d399' : '#38bdf8';

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Анализи и AI Одит</h1>
          <p className="text-sm text-zinc-400">Сравнение година/година, трендове по категории и топ разходи</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {year && (
            <div className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1">
              {[year - 1, year, year + 1].map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setYear(y)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                    year === y ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={auditLoading || loading}
            onClick={runAudit}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 text-white font-bold text-xs shadow-lg shadow-violet-500/20 disabled:opacity-50 transition"
          >
            {auditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            AI Финансов одит
          </button>
        </div>
      </div>

      {/* AI ОДИТ КАРТА */}
      {auditText && (
        <div className="rounded-3xl bg-gradient-to-br from-violet-500/[0.1] to-emerald-500/[0.05] border border-violet-400/30 p-6 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Gemini Одит за {year} г.
          </p>
          <p className="text-sm text-zinc-100 whitespace-pre-line leading-relaxed">{auditText}</p>
        </div>
      )}

      {/* ГОДИШНИ KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <p className="text-xs text-zinc-400">Приходи ({year})</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-400 tabular-nums">{fmtEur(data.curIncome)}</p>
        </div>
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <p className="text-xs text-zinc-400">Разходи ({year})</p>
          <p className="mt-1.5 text-2xl font-bold text-rose-400 tabular-nums">{fmtEur(data.curExpense)}</p>
        </div>
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <p className="text-xs text-zinc-400">Инвестирани ({year})</p>
          <p className="mt-1.5 text-2xl font-bold text-sky-400 tabular-nums">{fmtEur(data.curInvestments)}</p>
        </div>
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <p className="text-xs text-zinc-400">Реална норма на спестяване</p>
          <p className="mt-1.5 text-2xl font-bold text-white tabular-nums">{savingsRate}%</p>
          <p className="text-[11px] text-zinc-500 mt-0.5">вкл. инвестициите</p>
        </div>
      </div>

      {/* МЕСЕЧЕН ТРЕНД ПО КАТЕГОРИЯ (ЦЯЛАТА ИСТОРИЯ / 12М / ГОДИНА) */}
      <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-sky-400" />
              История по категория
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <span>
                Общо: <strong className="text-white tabular-nums">{fmtEur(catTrendSeries.total)}</strong>
              </span>
              <span>
                Средно: <strong className="text-white tabular-nums">{fmtEur(catTrendSeries.avg)}</strong> / мес.
              </span>
              {catTrendSeries.maxPoint && (
                <span>
                  Пик:{' '}
                  <strong className="text-white tabular-nums">
                    {fmtEur(catTrendSeries.maxPoint.value)}
                  </strong>{' '}
                  ({catTrendSeries.maxPoint.label})
                </span>
              )}
              {catTrendSeries.points.length > 0 && (
                <span className="text-zinc-500">{catTrendSeries.points.length} мес.</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded-xl p-0.5">
              {(
                [
                  { id: 'all', label: 'Цялата история' },
                  { id: '12m', label: '12 мес.' },
                  { id: 'year', label: year ? String(year) : 'Година' },
                ] as { id: CatRangeMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCatRange(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    catRange === opt.id ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              value={selectedCatId}
              onChange={(e) => setSelectedCatId(e.target.value)}
              className="rounded-xl bg-[#12151f] border border-white/[0.1] px-3 py-2 text-xs text-white max-w-full"
            >
              <optgroup label="Разходи">
                {expenseGroups.map(({ parent }) => (
                  <option key={parent.id} value={parent.id}>
                    {parent.icon} {parent.name}
                  </option>
                ))}
              </optgroup>
              {expenseGroups.some((g) => g.children.length > 0) && (
                <optgroup label="Подкатегории">
                  {expenseGroups.flatMap(({ parent, children }) =>
                    children.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {parent.icon} {parent.name} → {sub.name}
                      </option>
                    ))
                  )}
                </optgroup>
              )}
              {incomeCats.length > 0 && (
                <optgroup label="Приходи">
                  {incomeCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        <div className="h-64">
          {catHistoryLoading ? (
            <div className="h-full flex items-center justify-center text-xs text-zinc-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Зареждане на историята…
            </div>
          ) : catTrendSeries.points.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-zinc-500">
              Няма транзакции за тази категория.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={catTrendSeries.points}>
                <defs>
                  <linearGradient id="catGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={strokeColor} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={strokeColor} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#a1a1aa', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis hide />
                <Tooltip
                  formatter={(v) => fmtEur(Number(v ?? 0))}
                  contentStyle={{ backgroundColor: '#12151f', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 14 }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  name={isIncomeSelected ? 'Приход' : 'Разход'}
                  stroke={strokeColor}
                  strokeWidth={2.5}
                  fill="url(#catGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* YOY ГРАФИКА + ТОП 10 ТЪРГОВЦИ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-400" />
              Разходи: {year} спрямо {year ? year - 1 : ''} (YoY)
            </h2>
            <div className="flex items-center gap-3 text-xs text-zinc-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> {year}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-600" /> {year ? year - 1 : ''}
              </span>
            </div>
          </div>

          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.yoyData} barGap={3}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis hide />
                <Tooltip
                  formatter={(v) => fmtEur(Number(v ?? 0))}
                  contentStyle={{ backgroundColor: '#12151f', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 14 }}
                />
                <Bar dataKey="previous" name={String((year ?? 2026) - 1)} fill="#52525b" radius={[5, 5, 0, 0]} maxBarSize={16} />
                <Bar dataKey="current" name={String(year ?? 2026)} fill="#34d399" radius={[5, 5, 0, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" />
            Топ 10 бележки / търговци ({year})
          </h2>

          {data.topNotes.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">Няма данни за годината.</p>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {data.topNotes.map((n, idx) => (
                <div key={n.label} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-zinc-500 font-bold">{idx + 1}.</span>
                    <span className="text-zinc-100 font-medium truncate">{n.label}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-400 shrink-0">
                      {n.count}x
                    </span>
                  </div>
                  <span className="font-bold text-white tabular-nums shrink-0">{fmtEur(n.total)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
