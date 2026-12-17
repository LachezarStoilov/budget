'use client';

import { useMemo, useState } from 'react';
import { Sparkles, Check, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Category, CategoryBudget, RecurringRule, fmtEur } from '@/lib/types';

export interface HistTxSimple {
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  transaction_tags?: { tags: { name: string } | null }[];
}

interface Props {
  householdId: string;
  currentYm: string;
  monthLabel: string;
  categories: Category[];
  budgets: CategoryBudget[];
  rules: RecurringRule[];
  histTxs: HistTxSimple[];
  onUpdated: (msg: string) => void;
}

function ymFromIso(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function PlanVsReality({
  householdId,
  currentYm,
  monthLabel,
  categories,
  budgets,
  rules,
  histTxs,
  onUpdated,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [autoFilling, setAutoFilling] = useState(false);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const parentExpenseCats = useMemo(
    () => categories.filter((c) => !c.parent_id && c.type === 'expense' && !c.is_archived),
    [categories]
  );

  const budgetByCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of budgets) {
      if (b.year_month === 'DEFAULT' || b.year_month === currentYm) {
        if (b.year_month === currentYm || !m.has(b.category_id)) {
          m.set(b.category_id, Number(b.limit_eur));
        }
      }
    }
    return m;
  }, [budgets, currentYm]);

  // Реални приходи/разходи за текущия месец + 3-месечни средни по родителска категория
  const stats = useMemo(() => {
    let actualIncome = 0;
    const actualByParent = new Map<string, number>();
    const prevMonthsByParent = new Map<string, Map<string, number>>();

    for (const tx of histTxs) {
      const ym = ymFromIso(tx.occurred_at);
      const amt = Number(tx.amount_eur);

      if (tx.type === 'income') {
        if (ym === currentYm) actualIncome += amt;
        continue;
      }

      if (tx.type !== 'expense') continue;
      const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      if (!parent) continue;

      if (ym === currentYm) {
        actualByParent.set(parent.id, (actualByParent.get(parent.id) ?? 0) + amt);
      } else {
        const txTags = (tx.transaction_tags ?? []).map((x) => x.tags?.name?.toLowerCase() ?? '');
        if (txTags.includes('еднократен')) continue;
        const mMap = prevMonthsByParent.get(parent.id) ?? new Map<string, number>();
        mMap.set(ym, (mMap.get(ym) ?? 0) + amt);
        prevMonthsByParent.set(parent.id, mMap);
      }
    }

    const avgByParent = new Map<string, number>();
    for (const [pId, mMap] of prevMonthsByParent.entries()) {
      const vals = Array.from(mMap.values());
      const sum = vals.reduce((s, v) => s + v, 0);
      avgByParent.set(pId, Math.max(0, Math.round(sum / Math.max(1, vals.length))));
    }

    const plannedIncome = rules
      .filter((r) => r.is_active && r.type === 'income')
      .reduce((s, r) => s + Number(r.amount_eur), 0);

    return { actualIncome, plannedIncome, actualByParent, avgByParent };
  }, [histTxs, currentYm, catById, rules]);

  const rows = useMemo(() => {
    return parentExpenseCats
      .map((cat) => {
        const plan = budgetByCat.get(cat.id) ?? 0;
        const actual = Math.round((stats.actualByParent.get(cat.id) ?? 0) * 100) / 100;
        const avg3m = stats.avgByParent.get(cat.id) ?? 0;
        const remaining = Math.round((plan - actual) * 100) / 100;
        const pct = plan > 0 ? Math.min(100, Math.round((actual / plan) * 100)) : 0;
        return { cat, plan, actual, avg3m, remaining, pct };
      })
      .sort((a, b) => Math.max(b.plan, b.actual) - Math.max(a.plan, a.actual));
  }, [parentExpenseCats, budgetByCat, stats]);

  const totalPlanExp = rows.reduce((s, r) => s + r.plan, 0);
  const totalActualExp = rows.reduce((s, r) => s + r.actual, 0);
  const totalRemainingBuffer = rows.reduce((s, r) => s + Math.max(0, r.remaining), 0);

  async function saveLimit(categoryId: string, raw: string) {
    if (!householdId) return;
    const val = parseFloat(raw.replace(',', '.'));
    if (isNaN(val) || val < 0) return;

    setSavingId(categoryId);
    const { error } = await supabase.from('category_budgets').upsert(
      {
        household_id: householdId,
        category_id: categoryId,
        year_month: 'DEFAULT',
        limit_eur: Math.round(val * 100) / 100,
      },
      { onConflict: 'household_id,category_id,year_month' }
    );
    setSavingId(null);

    if (!error) {
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[categoryId];
        return copy;
      });
      onUpdated('Лимитът е запазен.');
    }
  }

  async function handleAutoFillFromHistory() {
    if (!householdId) return;
    if (
      !confirm(
        'Да заредя ли автоматични месечни лимити на база средните ти разходи от последните 3 месеца (без #Еднократен)? След това можеш да коригираш всяка цифра ръчно.'
      )
    ) {
      return;
    }
    setAutoFilling(true);
    const payload = parentExpenseCats
      .map((cat) => {
        const avg = stats.avgByParent.get(cat.id) ?? 0;
        if (avg <= 0) return null;
        return {
          household_id: householdId,
          category_id: cat.id,
          year_month: 'DEFAULT',
          limit_eur: avg,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (payload.length > 0) {
      await supabase
        .from('category_budgets')
        .upsert(payload, { onConflict: 'household_id,category_id,year_month' });
    }
    setAutoFilling(false);
    onUpdated('Автоматичният план от 3-месечната история е зареден!');
  }

  const incDiff = stats.actualIncome - stats.plannedIncome;

  return (
    <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            План vs. Реалност — <span className="capitalize text-emerald-400">{monthLabel}</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Месечни тавани по категории (включително динамични прогнози за комунални, храна и коли)
          </p>
        </div>

        <button
          type="button"
          disabled={autoFilling}
          onClick={handleAutoFillFromHistory}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold self-start sm:self-auto transition"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {autoFilling ? 'Изчисляване...' : 'Зареди план от 3м история'}
        </button>
      </div>

      {/* РЕД ПРИХОДИ */}
      <div className="rounded-2xl bg-emerald-500/[0.07] border border-emerald-500/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">Приходи за месеца</p>
          <p className="text-xs text-zinc-400 mt-0.5">
            План (от редовни приходи): <strong className="text-white">{fmtEur(stats.plannedIncome)}</strong>
          </p>
        </div>
        <div className="sm:text-right">
          <p className="text-xl font-bold text-white tabular-nums">{fmtEur(stats.actualIncome)}</p>
          <p className={`text-xs font-medium ${incDiff >= 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
            {stats.plannedIncome === 0
              ? 'Добави редовни заплати в таб „График и Кредити“'
              : incDiff >= 0
              ? `+${fmtEur(incDiff)} над очаквания доход`
              : `Остават ${fmtEur(Math.abs(incDiff))} очаквани приходи`}
          </p>
        </div>
      </div>

      {/* ТАБЛИЦА ПО КАТЕГОРИИ */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-white/[0.08] text-zinc-400">
              <th className="py-2.5 pr-3">Перо (Категория)</th>
              <th className="py-2.5 px-2 text-right">План / Лимит (€)</th>
              <th className="py-2.5 px-2 text-right">Реалност</th>
              <th className="py-2.5 pl-3">Статус / Свободен остатък</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {rows.map(({ cat, plan, actual, avg3m, remaining, pct }) => {
              const draftVal = drafts[cat.id];
              const isDirty = draftVal !== undefined && parseFloat(draftVal.replace(',', '.')) !== plan;
              const isOver = plan > 0 && actual > plan;
              const isDone = plan > 0 && !isOver && actual >= plan * 0.95;

              return (
                <tr key={cat.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 pr-3 min-w-[180px]">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-sm shrink-0"
                        style={{ backgroundColor: `${cat.color}22` }}
                      >
                        {cat.icon}
                      </span>
                      <div>
                        <p className="font-semibold text-zinc-100">{cat.name}</p>
                        {avg3m > 0 && (
                          <p className="text-[10px] text-zinc-500">3м средно: {fmtEur(avg3m)}</p>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="py-3 px-2 text-right">
                    <div className="inline-flex items-center justify-end gap-1">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draftVal !== undefined ? draftVal : plan > 0 ? String(plan) : ''}
                        placeholder={avg3m > 0 ? String(avg3m) : '0'}
                        onChange={(e) => setDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveLimit(cat.id, drafts[cat.id] ?? String(plan));
                          }
                        }}
                        className="w-24 text-right rounded-xl bg-white/[0.05] border border-white/[0.1] px-2.5 py-1.5 text-xs font-semibold text-white tabular-nums outline-none focus:border-emerald-400"
                      />
                      {isDirty && (
                        <button
                          type="button"
                          disabled={savingId === cat.id}
                          onClick={() => saveLimit(cat.id, draftVal)}
                          className="p-1.5 rounded-lg bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                          title="Запази лимита"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>

                  <td className="py-3 px-2 text-right font-bold text-white tabular-nums">
                    {fmtEur(actual)}
                  </td>

                  <td className="py-3 pl-3 min-w-[210px]">
                    {plan === 0 ? (
                      <span className="text-zinc-500">Няма зададен план</span>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          {isOver ? (
                            <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Надвишен с {fmtEur(Math.abs(remaining))}
                            </span>
                          ) : isDone ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Приключено ({fmtEur(remaining)} буфер)
                            </span>
                          ) : (
                            <span className="text-sky-300 font-medium">
                              Остават: <strong>{fmtEur(remaining)}</strong>
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-500 tabular-nums">{pct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isOver ? 'bg-rose-500' : isDone ? 'bg-emerald-400' : 'bg-sky-400'
                            }`}
                            style={{ width: `${Math.max(pct, 2)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-white/[0.12] font-bold text-white">
              <td className="pt-3.5 pr-3">ОБЩО РАЗХОДИ</td>
              <td className="pt-3.5 px-2 text-right tabular-nums">{fmtEur(totalPlanExp)}</td>
              <td className="pt-3.5 px-2 text-right tabular-nums text-rose-300">{fmtEur(totalActualExp)}</td>
              <td className="pt-3.5 pl-3 text-emerald-400 tabular-nums">
                Оставащ свободен буфер: {fmtEur(totalRemainingBuffer)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
