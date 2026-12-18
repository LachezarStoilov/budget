'use client';

import { useMemo, useState } from 'react';
import { Sparkles, Check, AlertTriangle, CheckCircle2, RotateCcw, Filter } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Category, CategoryBudget, RecurringOccurrence, RecurringRule, fmtEur } from '@/lib/types';

export interface HistTxSimple {
  id: string;
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  note?: string | null;
  transaction_tags?: { tag_id?: string; tags: { name: string; is_project?: boolean } | null }[];
}

interface Props {
  householdId: string;
  currentYm: string;
  monthLabel: string;
  categories: Category[];
  budgets: CategoryBudget[];
  rules: RecurringRule[];
  occurrences: RecurringOccurrence[];
  matchedPlanTxIds: Set<string>;
  histTxs: HistTxSimple[];
  compactMobile?: boolean;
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
  occurrences,
  matchedPlanTxIds,
  histTxs,
  compactMobile = false,
  onUpdated,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [onlyBase, setOnlyBase] = useState(true);
  const [editScope, setEditScope] = useState<'DEFAULT' | 'MONTH'>('DEFAULT');
  const [targetMonth, setTargetMonth] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [autoFilling, setAutoFilling] = useState(false);

  const activeScopeYm = editScope === 'DEFAULT' ? 'DEFAULT' : targetMonth || currentYm;

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const ruleById = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);
  const parentExpenseCats = useMemo(
    () => categories.filter((c) => !c.parent_id && c.type === 'expense' && !c.is_archived),
    [categories]
  );

  const defaultBudgetByCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of budgets) {
      if (b.year_month === 'DEFAULT') m.set(b.category_id, Number(b.limit_eur));
    }
    return m;
  }, [budgets]);

  const monthOverrideByCat = useMemo(() => {
    const m = new Map<string, number>();
    const ym = activeScopeYm === 'DEFAULT' ? currentYm : activeScopeYm;
    for (const b of budgets) {
      if (b.year_month === ym) m.set(b.category_id, Number(b.limit_eur));
    }
    return m;
  }, [budgets, activeScopeYm, currentYm]);

  // Автоматичен план от активните правила/вноски в Графика за текущия месец по родителска категория
  const scheduledByParent = useMemo(() => {
    const m = new Map<string, number>();
    for (const occ of occurrences) {
      if (occ.year_month !== currentYm || occ.status === 'skipped') continue;
      const rule = ruleById.get(occ.recurring_rule_id);
      if (!rule || !rule.is_active || rule.type !== 'expense' || !rule.category_id) continue;
      const cat = catById.get(rule.category_id);
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      if (!parent) continue;
      m.set(parent.id, (m.get(parent.id) ?? 0) + Number(occ.expected_amount));
    }
    return m;
  }, [occurrences, currentYm, ruleById, catById]);

  const stats = useMemo(() => {
    let actualIncome = 0;
    const baseByParent = new Map<string, number>();
    const extraByParent = new Map<string, number>();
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

      const tagsList = tx.transaction_tags ?? [];
      const isOneOff = tagsList.some((x) => (x.tags?.name ?? '').toLowerCase() === 'еднократен');
      const isProject = tagsList.some((x) => Boolean(x.tags?.is_project));
      const isMatchedEvent = matchedPlanTxIds.has(tx.id);
      const isExtraordinary = isOneOff || isProject || isMatchedEvent;

      if (ym === currentYm) {
        if (isExtraordinary) {
          extraByParent.set(parent.id, (extraByParent.get(parent.id) ?? 0) + amt);
        } else {
          baseByParent.set(parent.id, (baseByParent.get(parent.id) ?? 0) + amt);
        }
      } else {
        if (isExtraordinary) continue;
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

    return { actualIncome, plannedIncome, baseByParent, extraByParent, avgByParent };
  }, [histTxs, currentYm, catById, rules, matchedPlanTxIds]);

  const rows = useMemo(() => {
    return parentExpenseCats
      .map((cat) => {
        const defaultLimit = defaultBudgetByCat.get(cat.id);
        const monthOverride = monthOverrideByCat.get(cat.id);
        const scheduledPlan = Math.round((scheduledByParent.get(cat.id) ?? 0) * 100) / 100;

        // Ефективен план: сезонен override -> базов DEFAULT -> автоматично от графика (за Кредити и др.)
        const hasManualLimit =
          editScope === 'MONTH' ? monthOverride !== undefined : defaultLimit !== undefined;
        const effectivePlan =
          editScope === 'MONTH'
            ? monthOverride ?? defaultLimit ?? scheduledPlan
            : monthOverride ?? defaultLimit ?? scheduledPlan;

        const baseActual = Math.round((stats.baseByParent.get(cat.id) ?? 0) * 100) / 100;
        const extraActual = Math.round((stats.extraByParent.get(cat.id) ?? 0) * 100) / 100;
        const shownActual = onlyBase ? baseActual : Math.round((baseActual + extraActual) * 100) / 100;

        const avg3m = stats.avgByParent.get(cat.id) ?? 0;
        const remaining = Math.round((effectivePlan - shownActual) * 100) / 100;
        const pct = effectivePlan > 0 ? Math.min(100, Math.round((shownActual / effectivePlan) * 100)) : 0;

        return {
          cat,
          plan: effectivePlan,
          isFromSchedule: !hasManualLimit && defaultLimit === undefined && scheduledPlan > 0,
          hasMonthOverride: monthOverride !== undefined,
          actual: shownActual,
          extraActual,
          avg3m,
          remaining,
          pct,
        };
      })
      .sort((a, b) => Math.max(b.plan, b.actual) - Math.max(a.plan, a.actual));
  }, [parentExpenseCats, defaultBudgetByCat, monthOverrideByCat, scheduledByParent, editScope, stats, onlyBase]);

  const totalPlanExp = rows.reduce((s, r) => s + r.plan, 0);
  const totalActualExp = rows.reduce((s, r) => s + r.actual, 0);
  const totalExtra = rows.reduce((s, r) => s + r.extraActual, 0);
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
        year_month: activeScopeYm,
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
      onUpdated(
        activeScopeYm === 'DEFAULT'
          ? 'Базовият месечен лимит е запазен.'
          : `Сезонният лимит за ${activeScopeYm} е запазен.`
      );
    }
  }

  async function clearMonthOverride(categoryId: string) {
    if (!householdId) return;
    const ym = activeScopeYm === 'DEFAULT' ? currentYm : activeScopeYm;
    await supabase
      .from('category_budgets')
      .delete()
      .eq('household_id', householdId)
      .eq('category_id', categoryId)
      .eq('year_month', ym);
    onUpdated('Сезонната корекция е премахната.');
  }

  async function handleAutoFillFromHistory() {
    if (!householdId) return;
    if (
      !confirm(
        'Да заредя ли базови лимити на база последните 3 месеца (без проекти и #Еднократен)?'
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
    onUpdated('Автоматичният базов план е зареден.');
  }

  const incDiff = stats.actualIncome - stats.plannedIncome;

  // КОМПАКТЕН МОБИЛЕН ИЗГЛЕД (БЕЗ ХОРИЗОНТАЛЕН СКРОЛ)
  if (compactMobile) {
    return (
      <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">План vs. Реалност</h2>
            <p className="text-[11px] text-zinc-400 capitalize">{monthLabel}</p>
          </div>
          <button
            type="button"
            onClick={() => setOnlyBase((v) => !v)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              onlyBase
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-white/[0.05] border-white/[0.1] text-zinc-300'
            }`}
          >
            {onlyBase ? 'Само базови' : 'Всички'}
          </button>
        </div>

        <div className="space-y-2.5">
          {rows
            .filter((r) => r.plan > 0 || r.actual > 0)
            .map(({ cat, plan, actual, extraActual, remaining, pct }) => {
              const isOver = plan > 0 && actual > plan;
              return (
                <div key={cat.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-zinc-200 font-medium truncate">
                      {cat.icon} {cat.name}
                    </span>
                    <span className="tabular-nums shrink-0">
                      <strong className={isOver ? 'text-rose-400' : 'text-white'}>{fmtEur(actual)}</strong>
                      {plan > 0 && <span className="text-zinc-500"> / {fmtEur(plan)}</span>}
                    </span>
                  </div>
                  {plan > 0 && (
                    <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isOver ? 'bg-rose-500' : 'bg-emerald-400'}`}
                        style={{ width: `${Math.max(pct, 2)}%` }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10px]">
                    {onlyBase && extraActual > 0 ? (
                      <span className="text-violet-300">+{fmtEur(extraActual)} проекти/план</span>
                    ) : (
                      <span />
                    )}
                    {plan > 0 && (
                      <span className={isOver ? 'text-rose-400' : 'text-zinc-400'}>
                        {isOver ? `Над: ${fmtEur(Math.abs(remaining))}` : `Остават: ${fmtEur(remaining)}`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    );
  }

  // ПЪЛЕН ДЕСКТОП ИЗГЛЕД
  return (
    <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            План vs. Реалност — <span className="capitalize text-emerald-400">{monthLabel}</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Проекти, мачнати събития (Каско/Данъци) и #Еднократен се отделят от базовия таван
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setOnlyBase((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-semibold border transition ${
              onlyBase
                ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-300'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            {onlyBase ? 'Реалност: Само базови' : 'Реалност: Всички'}
          </button>

          <button
            type="button"
            disabled={autoFilling}
            onClick={handleAutoFillFromHistory}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {autoFilling ? 'Изчисляване...' : 'Зареди 3м средно'}
          </button>
        </div>
      </div>

      {/* ПРЕВКЛЮЧВАТЕЛ ЗА СЕЗОННИ КОРЕКЦИИ (DEFAULT vs КОНКРЕТЕН МЕСЕЦ) */}
      <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-zinc-400">Редактираш лимити за:</span>
          <div className="flex items-center bg-black/30 p-0.5 rounded-xl border border-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setEditScope('DEFAULT');
                setDrafts({});
              }}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                editScope === 'DEFAULT' ? 'bg-white text-zinc-950' : 'text-zinc-400'
              }`}
            >
              Базов (всеки месец)
            </button>
            <button
              type="button"
              onClick={() => {
                setEditScope('MONTH');
                if (!targetMonth) setTargetMonth(currentYm);
                setDrafts({});
              }}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                editScope === 'MONTH' ? 'bg-sky-400 text-zinc-950' : 'text-zinc-400'
              }`}
            >
              Сезонна корекция
            </button>
          </div>
        </div>

        {editScope === 'MONTH' && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-sky-300">Месец (напр. зимен ток):</span>
            <input
              type="month"
              value={targetMonth || currentYm}
              onChange={(e) => {
                setTargetMonth(e.target.value);
                setDrafts({});
              }}
              className="rounded-xl bg-[#12151f] border border-sky-400/40 px-2.5 py-1 text-xs font-semibold text-white outline-none"
            />
          </div>
        )}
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
              <th className="py-2.5 px-2 text-right">
                {editScope === 'MONTH' ? `Лимит (${activeScopeYm})` : 'Базов лимит (€)'}
              </th>
              <th className="py-2.5 px-2 text-right">Реалност</th>
              <th className="py-2.5 pl-3">Статус / Свободен остатък</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {rows.map(({ cat, plan, isFromSchedule, hasMonthOverride, actual, extraActual, avg3m, remaining, pct }) => {
              const draftVal = drafts[cat.id];
              const isDirty = draftVal !== undefined && parseFloat(draftVal.replace(',', '.')) !== plan;
              const isOver = plan > 0 && actual > plan;
              const isDone = plan > 0 && !isOver && actual >= plan * 0.95;

              return (
                <tr key={cat.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 pr-3 min-w-[200px]">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-sm shrink-0"
                        style={{ backgroundColor: `${cat.color}22` }}
                      >
                        {cat.icon}
                      </span>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-semibold text-zinc-100">{cat.name}</p>
                          {isFromSchedule && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                              От графика
                            </span>
                          )}
                          {hasMonthOverride && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                              Сезонен
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-zinc-500">
                          {avg3m > 0 ? `3м базово: ${fmtEur(avg3m)}` : 'Няма базова история'}
                          {onlyBase && extraActual > 0 && (
                            <span className="text-violet-300 ml-1.5">
                              • +{fmtEur(extraActual)} извънредни (план/проекти)
                            </span>
                          )}
                        </p>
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
                      {editScope === 'MONTH' && hasMonthOverride && !isDirty && (
                        <button
                          type="button"
                          onClick={() => clearMonthOverride(cat.id)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-amber-300"
                          title="Върни базовия лимит"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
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
              <td className="pt-3.5 pr-3">
                ОБЩО {onlyBase ? 'БАЗОВИ' : 'ВСИЧКИ'}
                {onlyBase && totalExtra > 0 && (
                  <span className="block text-[10px] font-normal text-violet-300">
                    Извънредни отделно: {fmtEur(totalExtra)}
                  </span>
                )}
              </td>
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
