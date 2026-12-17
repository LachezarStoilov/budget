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

interface AnalyticTx {
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  note: string | null;
}

export default function AnalyticsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [year, setYear] = useState<number | null>(null);
  const [selectedCatId, setSelectedCatId] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [txs, setTxs] = useState<AnalyticTx[]>([]);
  const [loading, setLoading] = useState(true);

  const [auditText, setAuditText] = useState<string | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  useEffect(() => {
    setYear(new Date().getFullYear());
  }, []);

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
          .select('occurred_at, type, amount_eur, category_id, note')
          .gte('occurred_at', startIso)
          .lt('occurred_at', endIso)
          .in('type', ['expense', 'income'])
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
  const parentExpenseCats = useMemo(
    () => categories.filter((c) => !c.parent_id && c.type === 'expense' && !c.is_archived),
    [categories]
  );

  useEffect(() => {
    if (!selectedCatId && parentExpenseCats.length > 0) {
      setSelectedCatId(parentExpenseCats[0].id);
    }
  }, [parentExpenseCats, selectedCatId]);

  const data = useMemo(() => {
    if (!year) {
      return {
        yoyData: [],
        catTrend: [],
        topNotes: [],
        curIncome: 0,
        curExpense: 0,
        curInvestments: 0,
        prevExpense: 0,
        catTotals: [] as { name: string; cur: number; prev: number }[],
      };
    }

    const yoy = BG_MONTHS_SHORT.map((label) => ({ label, current: 0, previous: 0 }));
    const catTrend = BG_MONTHS_SHORT.map((label) => ({ label, value: 0 }));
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

        if (selectedCatId && (parent?.id === selectedCatId || tx.category_id === selectedCatId)) {
          catTrend[m].value += amt;
        }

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
        current: Math.round(x.current),
        previous: Math.round(x.previous),
      })),
      catTrend: catTrend.map((x) => ({ ...x, value: Math.round(x.value) })),
      topNotes,
      curIncome,
      curExpense,
      curInvestments,
      prevExpense,
      catTotals,
    };
  }, [txs, year, catById, selectedCatId]);

  const catMonthlyAvg = useMemo(() => {
    const nonZero = data.catTrend.filter((x) => x.value > 0);
    if (nonZero.length === 0) return 0;
    return Math.round(nonZero.reduce((s, x) => s + x.value, 0) / nonZero.length);
  }, [data.catTrend]);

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

      {/* YOY ГРАФИКА */}
      <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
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

      {/* ТРЕНД ПО КАТЕГОРИЯ + ТОП 10 ТЪРГОВЦИ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-sky-400" />
                Месечен тренд по категория
              </h2>
              <p className="text-xs text-zinc-400">Средно: {fmtEur(catMonthlyAvg)} / мес.</p>
            </div>
            <select
              value={selectedCatId}
              onChange={(e) => setSelectedCatId(e.target.value)}
              className="rounded-xl bg-[#12151f] border border-white/[0.1] px-3 py-2 text-xs text-white"
            >
              {parentExpenseCats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon} {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.catTrend}>
                <defs>
                  <linearGradient id="catGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis hide />
                <Tooltip
                  formatter={(v) => fmtEur(Number(v ?? 0))}
                  contentStyle={{ backgroundColor: '#12151f', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 14 }}
                />
                <Area type="monotone" dataKey="value" name="Разход" stroke="#38bdf8" strokeWidth={2.5} fill="url(#catGrad)" />
              </AreaChart>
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
