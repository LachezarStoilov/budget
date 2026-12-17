'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Plus,
  Trash2,
  CheckCircle2,
  Lock,
  AlertTriangle,
  Sparkles,
  X,
  Check,
  Repeat,
  CalendarRange,
  Archive,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { createClient } from '@/lib/supabase/client';
import {
  Account,
  CashflowPlan,
  Category,
  MonthlyClosure,
  RecurringRule,
  Tag,
  fmtEur,
} from '@/lib/types';

const BG_MONTHS_SHORT = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

function toYearMonth(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function addMonths(base: Date, delta: number) {
  return new Date(base.getFullYear(), base.getMonth() + delta, 1);
}

function formatYearMonthBg(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return `${BG_MONTHS_SHORT[m - 1]} ${y}`;
}

interface HistTx {
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  recurring_rule_id: string | null;
  transaction_tags?: { tags: { name: string } | null }[];
}

export default function CashFlowPage() {
  const supabase = useMemo(() => createClient(), []);
  const [today, setToday] = useState<Date | null>(null);

  const [horizon, setHorizon] = useState<3 | 6 | 12>(6);
  const [activeTab, setActiveTab] = useState<'recurring' | 'plans' | 'closures'>('recurring');

  const [householdId, setHouseholdId] = useState('');
  const [variableOverride, setVariableOverride] = useState<number | null>(null);
  const [variableInput, setVariableInput] = useState('');

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [plans, setPlans] = useState<CashflowPlan[]>([]);
  const [closures, setClosures] = useState<MonthlyClosure[]>([]);
  const [histTxs, setHistTxs] = useState<HistTx[]>([]);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Форма: Ново повтарящо се правило / Кредит
  const [rName, setRName] = useState('');
  const [rType, setRType] = useState<'expense' | 'income'>('expense');
  const [rAmount, setRAmount] = useState('');
  const [rDay, setRDay] = useState('15');
  const [rAccountId, setRAccountId] = useState('');
  const [rCategoryId, setRCategoryId] = useState('');
  const [rHasInstallments, setRHasInstallments] = useState(false);
  const [rTotalInst, setRTotalInst] = useState('');
  const [rPaidInst, setRPaidInst] = useState('0');

  // Форма: Ново планирано събитие (Каско, Почивка, Бонус...)
  const [pMonth, setPMonth] = useState('');
  const [pTitle, setPTitle] = useState('');
  const [pType, setPType] = useState<'expense' | 'income'>('expense');
  const [pAmount, setPAmount] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pTagId, setPTagId] = useState('');

  // Модал: Приключи месеца (Month-End Close)
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeTargetYm, setCloseTargetYm] = useState('');
  const [realBalances, setRealBalances] = useState<Record<string, string>>({});
  const [applyAdjustments, setApplyAdjustments] = useState(true);
  const [closingMonth, setClosingMonth] = useState(false);

  useEffect(() => {
    const now = new Date();
    setToday(now);
    const nextYm = toYearMonth(addMonths(now, 1));
    setPMonth(nextYm);
    setCloseTargetYm(toYearMonth(now));
  }, []);

  useEffect(() => {
    if (!today) return;
    let active = true;

    async function loadAll() {
      setLoading(true);
      const fourMonthsAgo = addMonths(today!, -3).toISOString();

      const [hhRes, accRes, catRes, tagRes, ruleRes, planRes, closRes, txRes] = await Promise.all([
        supabase.from('households').select('id, monthly_variable_budget').limit(1).single(),
        supabase.from('account_balances').select('*').eq('is_archived', false).order('name'),
        supabase.from('categories').select('*').eq('is_archived', false).order('sort_order'),
        supabase.from('tags').select('*').eq('is_active', true).order('name'),
        supabase.from('recurring_rules').select('*').order('is_active', { ascending: false }).order('day_of_month'),
        supabase.from('cashflow_plans').select('*').order('year_month'),
        supabase.from('monthly_closures').select('*').order('year_month', { ascending: false }),
        supabase
          .from('transactions')
          .select('occurred_at, type, amount_eur, category_id, recurring_rule_id, transaction_tags(tags(name))')
          .gte('occurred_at', fourMonthsAgo)
          .in('type', ['expense', 'income'])
          .limit(3000),
      ]);

      if (!active) return;

      if (hhRes.data) {
        setHouseholdId(hhRes.data.id);
        const ov = hhRes.data.monthly_variable_budget != null ? Number(hhRes.data.monthly_variable_budget) : null;
        setVariableOverride(ov);
        setVariableInput(ov != null ? String(ov) : '');
      }
      if (accRes.data) {
        const accs = accRes.data as Account[];
        setAccounts(accs);
        if (accs[0] && !rAccountId) setRAccountId(accs[0].id);
      }
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (tagRes.data) setTags(tagRes.data as Tag[]);
      if (ruleRes.data) setRules(ruleRes.data as RecurringRule[]);
      if (planRes.data) setPlans(planRes.data as CashflowPlan[]);
      if (closRes.data) setClosures(closRes.data as MonthlyClosure[]);
      if (txRes.data) setHistTxs(txRes.data as unknown as HistTx[]);

      setLoading(false);
    }

    loadAll();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, reloadKey, supabase]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const currentYm = today ? toYearMonth(today) : '';
  const totalCurrentBalance = useMemo(
    () => accounts.reduce((s, a) => s + Number(a.current_balance ?? 0), 0),
    [accounts]
  );

  // Изчисляване на автоматичната средна стойност за променливи разходи (последните 3 пълни месеца)
  const variableStats = useMemo(() => {
    if (!today) return { autoAvg: 0, currentMonthSpent: 0 };

    const curYm = toYearMonth(today);
    const prev3Yms = new Set([
      toYearMonth(addMonths(today, -1)),
      toYearMonth(addMonths(today, -2)),
      toYearMonth(addMonths(today, -3)),
    ]);

    // Категории, които вече са покрити от активни фиксирани правила -> не ги броим в променливите
    const fixedCatIds = new Set<string>();
    for (const r of rules) {
      if (r.is_active && r.type === 'expense' && r.category_id) {
        fixedCatIds.add(r.category_id);
        const c = catById.get(r.category_id);
        if (c?.parent_id) fixedCatIds.add(c.parent_id);
      }
    }

    const monthlyTotals = new Map<string, number>();
    let currentMonthSpent = 0;

    for (const tx of histTxs) {
      if (tx.type !== 'expense') continue;
      if (tx.recurring_rule_id) continue;

      const txTags = (tx.transaction_tags ?? []).map((x) => x.tags?.name?.toLowerCase() ?? '');
      if (txTags.includes('еднократен')) continue;

      const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      if (cat?.is_investment || parent?.is_investment) continue;
      if (tx.category_id && (fixedCatIds.has(tx.category_id) || (parent && fixedCatIds.has(parent.id)))) {
        continue;
      }

      const ym = toYearMonth(new Date(tx.occurred_at));
      const amt = Number(tx.amount_eur);

      if (ym === curYm) {
        currentMonthSpent += amt;
      } else if (prev3Yms.has(ym)) {
        monthlyTotals.set(ym, (monthlyTotals.get(ym) ?? 0) + amt);
      }
    }

    const activeMonths = monthlyTotals.size || 1;
    const sumPrev3 = Array.from(monthlyTotals.values()).reduce((s, v) => s + v, 0);
    return {
      autoAvg: Math.max(0, Math.round(sumPrev3 / activeMonths)),
      currentMonthSpent: Math.max(0, Math.round(currentMonthSpent)),
    };
  }, [today, histTxs, rules, catById]);

  const effectiveVariableMonthly = variableOverride ?? variableStats.autoAvg;

  // ДВИГАТЕЛ НА ПРОГНОЗАТА (3 / 6 / 12 МЕСЕЦА)
  const projection = useMemo(() => {
    if (!today) return [];

    const activeRules = rules.filter((r) => r.is_active);
    const remainingMap = new Map<string, number>();
    for (const r of activeRules) {
      if (r.total_installments != null) {
        remainingMap.set(r.id, Math.max(0, r.total_installments - (r.paid_installments ?? 0)));
      }
    }

    const rows: {
      ym: string;
      label: string;
      isCurrent: boolean;
      opening: number;
      income: number;
      fixedExpense: number;
      plannedExpense: number;
      variableExpense: number;
      net: number;
      closing: number;
      finishingLoans: string[];
      planNotes: string[];
    }[] = [];

    let runningBalance = totalCurrentBalance;

    for (let i = 0; i < horizon; i++) {
      const mDate = addMonths(today, i);
      const ym = toYearMonth(mDate);
      const isCurrent = i === 0;
      const opening = runningBalance;

      let income = 0;
      let fixedExpense = 0;
      let plannedExpense = 0;
      const finishingLoans: string[] = [];
      const planNotes: string[] = [];

      // 1. Повтарящи се приходи, фиксирани разходи и кредити с брояч
      for (const r of activeRules) {
        // Ако правилото вече е платено този месец -> не го броим повторно в текущия месец
        if (isCurrent && r.last_paid_month === ym) continue;
        // Ако правилото започва в бъдещ месец
        if (r.start_date && r.start_date.slice(0, 7) > ym) continue;
        // Ако има крайна дата и е минала
        if (r.end_date && r.end_date.slice(0, 7) < ym) continue;

        if (r.total_installments != null) {
          const rem = remainingMap.get(r.id) ?? 0;
          if (rem <= 0) continue;
          if (r.type === 'income') income += Number(r.amount_eur);
          else fixedExpense += Number(r.amount_eur);
          remainingMap.set(r.id, rem - 1);
          if (rem - 1 === 0) {
            finishingLoans.push(r.name);
          }
        } else {
          if (r.type === 'income') income += Number(r.amount_eur);
          else fixedExpense += Number(r.amount_eur);
        }
      }

      // 2. Планирани бъдещи събития (Каско, Почивки, Бонуси...)
      for (const p of plans) {
        if (p.year_month !== ym) continue;
        if (p.type === 'income') {
          income += Number(p.amount_eur);
          planNotes.push(`+${p.title}`);
        } else {
          plannedExpense += Number(p.amount_eur);
          planNotes.push(p.title);
        }
      }

      // 3. Променливи разходи (за текущия месец само остатъкът до средното)
      const variableExpense = isCurrent
        ? Math.max(0, effectiveVariableMonthly - variableStats.currentMonthSpent)
        : effectiveVariableMonthly;

      const net = income - fixedExpense - plannedExpense - variableExpense;
      const closing = opening + net;
      runningBalance = closing;

      rows.push({
        ym,
        label: formatYearMonthBg(ym),
        isCurrent,
        opening: Math.round(opening),
        income: Math.round(income),
        fixedExpense: Math.round(fixedExpense),
        plannedExpense: Math.round(plannedExpense),
        variableExpense: Math.round(variableExpense),
        net: Math.round(net),
        closing: Math.round(closing),
        finishingLoans,
        planNotes,
      });
    }

    return rows;
  }, [today, horizon, rules, plans, totalCurrentBalance, effectiveVariableMonthly, variableStats.currentMonthSpent]);

  const minPoint = useMemo(() => {
    if (projection.length === 0) return null;
    return projection.reduce((min, row) => (row.closing < min.closing ? row : min), projection[0]);
  }, [projection]);

  const endPoint = projection.length > 0 ? projection[projection.length - 1] : null;

  // Запис на ръчно зададен променлив бюджет
  async function handleSaveVariableBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!householdId) return;
    const val = variableInput.trim() === '' ? null : parseFloat(variableInput.replace(',', '.'));
    if (val !== null && (isNaN(val) || val < 0)) return;

    const { error } = await supabase
      .from('households')
      .update({ monthly_variable_budget: val })
      .eq('id', householdId);

    if (!error) {
      setVariableOverride(val);
      notify(val === null ? 'Върната е автоматичната база.' : 'Месечният променлив бюджет е обновен.');
    }
  }

  // Добавяне на правило / кредит
  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(rAmount.replace(',', '.'));
    if (!rName.trim() || !amt || amt <= 0 || !householdId) return;

    const totalInst = rHasInstallments ? parseInt(rTotalInst, 10) || null : null;
    const paidInst = rHasInstallments ? parseInt(rPaidInst, 10) || 0 : 0;

    const { error } = await supabase.from('recurring_rules').insert({
      household_id: householdId,
      name: rName.trim(),
      type: rType,
      amount_eur: amt,
      account_id: rAccountId || null,
      category_id: rCategoryId || null,
      day_of_month: Math.min(31, Math.max(1, parseInt(rDay, 10) || 1)),
      total_installments: totalInst,
      paid_installments: paidInst,
      start_date: (today ?? new Date()).toISOString().slice(0, 10),
      is_active: totalInst ? paidInst < totalInst : true,
    });

    if (error) return alert('Грешка: ' + error.message);

    setRName('');
    setRAmount('');
    setRHasInstallments(false);
    setRTotalInst('');
    setRPaidInst('0');
    notify('Правилото е добавено в прогнозата.');
    setReloadKey((k) => k + 1);
  }

  // 1-клик: Отчети вноска / Запиши редовно плащане за текущия месец
  async function handlePostRulePayment(rule: RecurringRule) {
    if (!householdId || !today) return;
    const targetAccountId = rule.account_id ?? accounts[0]?.id;
    if (!targetAccountId) return alert('Няма налична сметка.');

    const nextInst = rule.total_installments != null ? (rule.paid_installments ?? 0) + 1 : null;
    const noteText =
      nextInst != null ? `${rule.name} ${nextInst}/${rule.total_installments}` : rule.name;

    if (
      !confirm(
        `Да запиша ли транзакция "${noteText}" за ${fmtEur(Number(rule.amount_eur))} и да я отбележа като платена за ${formatYearMonthBg(
          currentYm
        )}?`
      )
    ) {
      return;
    }

    const { data: userRes } = await supabase.auth.getUser();

    const { error: txErr } = await supabase.from('transactions').insert({
      household_id: householdId,
      occurred_at: new Date().toISOString(),
      type: rule.type,
      amount_eur: Number(rule.amount_eur),
      account_id: targetAccountId,
      category_id: rule.category_id,
      note: noteText,
      recurring_rule_id: rule.id,
      created_by: userRes.user?.id ?? null,
    });

    if (txErr) return alert('Грешка при запис на транзакция: ' + txErr.message);

    const updates: Record<string, unknown> = { last_paid_month: currentYm };
    if (nextInst != null && rule.total_installments != null) {
      updates.paid_installments = nextInst;
      if (nextInst >= rule.total_installments) {
        updates.is_active = false;
      }
    }

    await supabase.from('recurring_rules').update(updates).eq('id', rule.id);
    notify(`Отчетено: ${noteText}`);
    setReloadKey((k) => k + 1);
  }

  async function handleToggleRule(rule: RecurringRule) {
    await supabase.from('recurring_rules').update({ is_active: !rule.is_active }).eq('id', rule.id);
    setReloadKey((k) => k + 1);
  }

  async function handleDeleteRule(id: string) {
    if (!confirm('Да изтрия ли това правило? Старите транзакции ще се запазят.')) return;
    await supabase.from('recurring_rules').delete().eq('id', id);
    notify('Правилото е изтрито.');
    setReloadKey((k) => k + 1);
  }

  // Добавяне / триене на планирано събитие
  async function handleAddPlan(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(pAmount.replace(',', '.'));
    if (!pTitle.trim() || !pMonth || !amt || amt <= 0 || !householdId) return;

    const { error } = await supabase.from('cashflow_plans').insert({
      household_id: householdId,
      year_month: pMonth,
      title: pTitle.trim(),
      type: pType,
      amount_eur: amt,
      category_id: pCategoryId || null,
      tag_id: pTagId || null,
      is_one_off: true,
    });

    if (error) return alert('Грешка: ' + error.message);
    setPTitle('');
    setPAmount('');
    notify('Планираното събитие е добавено.');
    setReloadKey((k) => k + 1);
  }

  async function handleDeletePlan(id: string) {
    await supabase.from('cashflow_plans').delete().eq('id', id);
    setReloadKey((k) => k + 1);
  }

  // Отваряне на модал „Приключи месеца“
  function openCloseMonthModal() {
    const initial: Record<string, string> = {};
    for (const acc of accounts) {
      initial[acc.id] = Number(acc.current_balance ?? 0).toFixed(2);
    }
    setRealBalances(initial);
    setApplyAdjustments(true);
    setShowCloseModal(true);
  }

  // Изпълнение на „Приключи месеца“
  async function handleConfirmCloseMonth(e: React.FormEvent) {
    e.preventDefault();
    if (!householdId || !closeTargetYm) return;

    setClosingMonth(true);
    const [yr, mo] = closeTargetYm.split('-').map(Number);
    const startIso = new Date(yr, mo - 1, 1).toISOString();
    const endIso = new Date(yr, mo, 1).toISOString();

    // 1. Ако потребителят е коригирал реални салда -> записваме adjustment транзакции
    let totalAdjustmentDiff = 0;
    const adjRows: Record<string, unknown>[] = [];
    const { data: userRes } = await supabase.auth.getUser();

    if (applyAdjustments) {
      const adjDate =
        closeTargetYm === currentYm
          ? new Date().toISOString()
          : new Date(yr, mo, 0, 23, 55, 0).toISOString();

      for (const acc of accounts) {
        const sysVal = Number(acc.current_balance ?? 0);
        const realVal = parseFloat((realBalances[acc.id] ?? String(sysVal)).replace(',', '.'));
        if (isNaN(realVal)) continue;
        const diff = Math.round((realVal - sysVal) * 100) / 100;
        if (Math.abs(diff) >= 0.01) {
          totalAdjustmentDiff += diff;
          adjRows.push({
            household_id: householdId,
            occurred_at: adjDate,
            type: 'adjustment',
            amount_eur: diff,
            account_id: acc.id,
            note: `Сверка при приключване (${closeTargetYm})`,
            created_by: userRes.user?.id ?? null,
          });
        }
      }

      if (adjRows.length > 0) {
        const { error: adjErr } = await supabase.from('transactions').insert(adjRows);
        if (adjErr) {
          alert('Грешка при запис на корекция: ' + adjErr.message);
          setClosingMonth(false);
          return;
        }
      }
    }

    // 2. Изчисляване на официалните тотали за приключвания месец
    const { data: monthTxs } = await supabase
      .from('transactions')
      .select('type, amount_eur, category_id')
      .gte('occurred_at', startIso)
      .lt('occurred_at', endIso)
      .in('type', ['expense', 'income']);

    let mInc = 0;
    let mExp = 0;
    let mInv = 0;

    for (const t of monthTxs ?? []) {
      const amt = Number(t.amount_eur);
      if (t.type === 'income') {
        mInc += amt;
      } else {
        mExp += amt;
        const cat = t.category_id ? catById.get(t.category_id) : undefined;
        const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
        if (cat?.is_investment || parent?.is_investment) mInv += amt;
      }
    }

    const finalClosingBalance = Math.round((totalCurrentBalance + totalAdjustmentDiff) * 100) / 100;
    const prevYm = toYearMonth(new Date(yr, mo - 2, 1));
    const prevClosure = closures.find((c) => c.year_month === prevYm);
    const openingBalance = prevClosure
      ? Number(prevClosure.closing_balance)
      : Math.round((finalClosingBalance - (mInc - mExp)) * 100) / 100;

    const { error: closeErr } = await supabase.from('monthly_closures').upsert(
      {
        household_id: householdId,
        year_month: closeTargetYm,
        opening_balance: openingBalance,
        closing_balance: finalClosingBalance,
        total_income: Math.round(mInc * 100) / 100,
        total_expense: Math.round(mExp * 100) / 100,
        total_investments: Math.round(mInv * 100) / 100,
        closed_at: new Date().toISOString(),
      },
      { onConflict: 'household_id,year_month' }
    );

    setClosingMonth(false);
    if (closeErr) return alert('Грешка при приключване: ' + closeErr.message);

    setShowCloseModal(false);
    notify(`Месец ${formatYearMonthBg(closeTargetYm)} е приключен и прогнозата е обновена!`);
    setReloadKey((k) => k + 1);
  }

  async function handleDeleteClosure(id: string) {
    if (!confirm('Да отключа ли този месец (изтрива записа от архива на приключени месеци)?')) return;
    await supabase.from('monthly_closures').delete().eq('id', id);
    notify('Месецът е отключен.');
    setReloadKey((k) => k + 1);
  }

  const closeMonthOptions = useMemo(() => {
    if (!today) return [];
    return [0, -1, -2].map((delta) => {
      const ym = toYearMonth(addMonths(today, delta));
      return { ym, label: formatYearMonthBg(ym) };
    });
  }, [today]);

  const catOptionsForRule = categories.filter((c) => c.type === rType);
  const catOptionsForPlan = categories.filter((c) => c.type === pType);

  function catLabel(c: Category) {
    const parent = c.parent_id ? catById.get(c.parent_id) : null;
    return parent ? `${parent.icon} ${parent.name} → ${c.name}` : `${c.icon} ${c.name}`;
  }

  const totalReconcileDiff = useMemo(() => {
    let diff = 0;
    for (const acc of accounts) {
      const sysVal = Number(acc.current_balance ?? 0);
      const realVal = parseFloat((realBalances[acc.id] ?? String(sysVal)).replace(',', '.'));
      if (!isNaN(realVal)) diff += realVal - sysVal;
    }
    return Math.round(diff * 100) / 100;
  }, [accounts, realBalances]);

  return (
    <div className="space-y-6">
      {/* HEADER + ХОРИЗОНТ + БУТОН „ПРИКЛЮЧИ МЕСЕЦА“ */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-white">Динамичен Cash Flow</h1>
            {toast && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
                <Check className="w-3.5 h-3.5" /> {toast}
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-400">
            Прогноза на наличностите, кредити с брояч и месечно приключване
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1">
            {([3, 6, 12] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  horizon === h ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {h} мес.
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openCloseMonthModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-xs shadow-lg shadow-emerald-500/20 transition"
          >
            <Lock className="w-3.5 h-3.5" />
            Приключи месеца
          </button>
        </div>
      </div>

      {/* KPI ЛЕНТА */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <p className="text-xs text-zinc-400">Текуща наличност (База)</p>
          <p className="mt-1.5 text-2xl font-bold text-white tabular-nums">{fmtEur(totalCurrentBalance)}</p>
          <p className="mt-1 text-[11px] text-zinc-500">
            {closures[0]
              ? `Последно приключен: ${formatYearMonthBg(closures[0].year_month)}`
              : 'Все още няма приключен месец'}
          </p>
        </div>

        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs text-zinc-400">Променливи / мес.</p>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-300">
              {variableOverride != null ? 'Ръчна база' : 'Авто (3м)'}
            </span>
          </div>
          <p className="mt-1.5 text-2xl font-bold text-sky-400 tabular-nums">
            {fmtEur(effectiveVariableMonthly)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Авто база: {fmtEur(variableStats.autoAvg)} • Този мес.: {fmtEur(variableStats.currentMonthSpent)}
          </p>
        </div>

        <div
          className={`rounded-3xl border p-5 ${
            minPoint && minPoint.closing < 0
              ? 'bg-rose-500/[0.08] border-rose-500/30'
              : 'bg-white/[0.03] border-white/[0.07]'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs text-zinc-400">Най-ниска точка ({horizon}м)</p>
            {minPoint && minPoint.closing < 0 && <AlertTriangle className="w-4 h-4 text-rose-400" />}
          </div>
          <p
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              minPoint && minPoint.closing < 0 ? 'text-rose-400' : 'text-white'
            }`}
          >
            {minPoint ? fmtEur(minPoint.closing) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {minPoint ? `През ${minPoint.label}` : ''}
          </p>
        </div>

        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
          <p className="text-xs text-zinc-400">Прогноза след {horizon} мес.</p>
          <p
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              endPoint && endPoint.closing >= totalCurrentBalance ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {endPoint ? fmtEur(endPoint.closing) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {endPoint ? `Край на ${endPoint.label}` : ''}
          </p>
        </div>
      </div>

      {/* ГРАФИКА НА ПРОГНОЗАТА + БЪРЗ СИМУЛАТОР НА ПРОМЕНЛИВИ РАЗХОДИ */}
      <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              Крива на свободните средства (край на всеки месец)
            </h2>
            <p className="text-xs text-zinc-400">
              Без #Еднократен и без двойно броене на категориите с фиксирани правила
            </p>
          </div>

          <form onSubmit={handleSaveVariableBudget} className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-zinc-400">Симулация променливи (€):</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder={String(variableStats.autoAvg)}
              value={variableInput}
              onChange={(e) => setVariableInput(e.target.value)}
              className="w-24 rounded-xl bg-white/[0.05] border border-white/[0.1] px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition"
            >
              Приложи
            </button>
            {variableOverride != null && (
              <button
                type="button"
                onClick={async () => {
                  await supabase.from('households').update({ monthly_variable_budget: null }).eq('id', householdId);
                  setVariableOverride(null);
                  setVariableInput('');
                  notify('Върната е автоматичната база.');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-zinc-400 hover:text-white"
                title="Върни автоматичното средно"
              >
                <RotateCcw className="w-3 h-3" /> Авто
              </button>
            )}
          </form>
        </div>

        {loading ? (
          <div className="h-60 rounded-2xl bg-white/[0.03] animate-pulse" />
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={projection} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="cashflowGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: '#71717a', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v}€`}
                  width={56}
                />
                <ReferenceLine y={0} stroke="#f43f5e" strokeDasharray="4 4" />
                <Tooltip
                  formatter={(v) => fmtEur(Number(v ?? 0))}
                  contentStyle={{
                    backgroundColor: '#12151f',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: 14,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="closing"
                  name="Крайно салдо"
                  stroke="#34d399"
                  strokeWidth={2.5}
                  fill="url(#cashflowGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* МЕСЕЧНА ТАБЛИЦА НА ПАРИЧНИЯ ПОТОК */}
        <div className="overflow-x-auto pt-2">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-zinc-400">
                <th className="py-2.5 pr-3 font-medium">Месец</th>
                <th className="py-2.5 px-2 font-medium text-right">Начало</th>
                <th className="py-2.5 px-2 font-medium text-right">Приходи</th>
                <th className="py-2.5 px-2 font-medium text-right">Фиксирани</th>
                <th className="py-2.5 px-2 font-medium text-right">Събития</th>
                <th className="py-2.5 px-2 font-medium text-right">Променливи</th>
                <th className="py-2.5 px-2 font-medium text-right">Нето</th>
                <th className="py-2.5 pl-2 font-medium text-right">Крайно салдо</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {projection.map((row) => (
                <tr key={row.ym} className="hover:bg-white/[0.02]">
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-zinc-100 flex items-center gap-1.5 flex-wrap">
                      <span>{row.label}</span>
                      {row.isCurrent && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                          Остатък
                        </span>
                      )}
                    </div>
                    {row.finishingLoans.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {row.finishingLoans.map((loan) => (
                          <span
                            key={loan}
                            className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300"
                          >
                            <Sparkles className="w-2.5 h-2.5" /> Приключва: {loan}
                          </span>
                        ))}
                      </div>
                    )}
                    {row.planNotes.length > 0 && (
                      <p className="mt-0.5 text-[10px] text-violet-300 truncate max-w-[200px]">
                        {row.planNotes.join(', ')}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-zinc-400">{fmtEur(row.opening)}</td>
                  <td className="py-3 px-2 text-right tabular-nums text-emerald-400">
                    {row.income > 0 ? `+${fmtEur(row.income)}` : '—'}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-zinc-200">
                    {row.fixedExpense > 0 ? `-${fmtEur(row.fixedExpense)}` : '—'}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-violet-300">
                    {row.plannedExpense > 0 ? `-${fmtEur(row.plannedExpense)}` : '—'}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-zinc-300">
                    -{fmtEur(row.variableExpense)}
                  </td>
                  <td
                    className={`py-3 px-2 text-right tabular-nums font-medium ${
                      row.net >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {row.net >= 0 ? '+' : ''}
                    {fmtEur(row.net)}
                  </td>
                  <td
                    className={`py-3 pl-2 text-right tabular-nums font-bold ${
                      row.closing < 0 ? 'text-rose-400' : 'text-white'
                    }`}
                  >
                    {fmtEur(row.closing)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ТАБОВЕ ЗА УПРАВЛЕНИЕ: КРЕДИТИ И ФИКСИРАНИ | ПЛАНИРАНИ СЪБИТИЯ | ПРИКЛЮЧЕНИ МЕСЕЦИ */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              { id: 'recurring', label: `Кредити и Фиксирани (${rules.filter((r) => r.is_active).length})`, icon: Repeat },
              { id: 'plans', label: `Планирани събития (${plans.length})`, icon: CalendarRange },
              { id: 'closures', label: `Приключени месеци (${closures.length})`, icon: Archive },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-semibold border transition ${
                activeTab === id
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* ТАБ 1: КРЕДИТИ, ВНОСКИ И РЕДОВНИ ПЛАЩАНИЯ */}
        {activeTab === 'recurring' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Списък */}
            <div className="lg:col-span-7 space-y-3">
              {rules.length === 0 ? (
                <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-8 text-center text-sm text-zinc-400">
                  Добави редовните заплати, ипотеката, месечните инвестиции и кредитите с брояч (напр. 11/18), за да оживее прогнозата горе.
                </div>
              ) : (
                rules.map((r) => {
                  const isPaidThisMonth = r.last_paid_month === currentYm;
                  const cat = r.category_id ? catById.get(r.category_id) : undefined;
                  const hasCounter = r.total_installments != null && r.total_installments > 0;
                  const pct = hasCounter
                    ? Math.min(100, Math.round((r.paid_installments / r.total_installments!) * 100))
                    : 0;
                  const remaining = hasCounter ? Math.max(0, r.total_installments! - r.paid_installments) : null;

                  return (
                    <div
                      key={r.id}
                      className={`rounded-3xl border p-5 space-y-3 transition ${
                        r.is_active
                          ? 'bg-white/[0.03] border-white/[0.08]'
                          : 'bg-white/[0.015] border-white/[0.04] opacity-60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                r.type === 'income'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {r.type === 'income' ? 'Приход' : 'Разход'}
                            </span>
                            <h3 className="font-semibold text-white truncate">{r.name}</h3>
                            {isPaidThisMonth && (
                              <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                                <CheckCircle2 className="w-3 h-3" /> Отчетено за {formatYearMonthBg(currentYm)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400 mt-1">
                            Ден {r.day_of_month} от месеца {cat ? `• ${cat.icon} ${cat.name}` : ''}
                          </p>
                        </div>

                        <p
                          className={`text-lg font-bold tabular-nums shrink-0 ${
                            r.type === 'income' ? 'text-emerald-400' : 'text-white'
                          }`}
                        >
                          {r.type === 'income' ? '+' : '-'}
                          {fmtEur(Number(r.amount_eur))}
                        </p>
                      </div>

                      {hasCounter && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-300 font-medium">
                              Вноска {r.paid_installments} / {r.total_installments}
                            </span>
                            <span className="text-zinc-400">
                              {remaining === 0
                                ? 'Погасен изцяло!'
                                : `Остават ${remaining} вноски (${fmtEur(remaining! * Number(r.amount_eur))})`}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                        <div className="flex items-center gap-2">
                          {r.is_active && !isPaidThisMonth && (
                            <button
                              type="button"
                              onClick={() => handlePostRulePayment(r)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition"
                            >
                              <Play className="w-3 h-3" />
                              {hasCounter ? 'Отчети вноска (+1)' : 'Запиши за месеца'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleRule(r)}
                            className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-xs text-zinc-400 hover:text-white transition"
                          >
                            {r.is_active ? 'Пауза' : 'Активирай'}
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteRule(r.id)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Форма за добавяне на правило / кредит */}
            <form
              onSubmit={handleAddRule}
              className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-semibold text-white">Ново фиксирано / Кредит</h3>
              </div>

              <div className="grid grid-cols-2 bg-white/[0.04] p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setRType('expense');
                    setRCategoryId('');
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold ${
                    rType === 'expense' ? 'bg-rose-500 text-white' : 'text-zinc-400'
                  }`}
                >
                  Разход / Кредит
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRType('income');
                    setRCategoryId('');
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold ${
                    rType === 'income' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  Редовен приход
                </button>
              </div>

              <input
                type="text"
                required
                placeholder="Име (напр. Заплата Лъчо, Ипотека, Кредит iPhone)"
                value={rName}
                onChange={(e) => setRName(e.target.value)}
                className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Месечна сума (€)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="262.02"
                    value={rAmount}
                    onChange={(e) => setRAmount(e.target.value)}
                    className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Ден от месеца</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={rDay}
                    onChange={(e) => setRDay(e.target.value)}
                    className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={rCategoryId}
                  onChange={(e) => setRCategoryId(e.target.value)}
                  className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                >
                  <option value="">Категория...</option>
                  {catOptionsForRule.map((c) => (
                    <option key={c.id} value={c.id}>
                      {catLabel(c)}
                    </option>
                  ))}
                </select>

                <select
                  value={rAccountId}
                  onChange={(e) => setRAccountId(e.target.value)}
                  className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              {rType === 'expense' && (
                <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-3.5 space-y-3">
                  <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                    <span>Кредит / разсрочка с краен брой вноски (напр. 11/18)</span>
                    <input
                      type="checkbox"
                      checked={rHasInstallments}
                      onChange={(e) => setRHasInstallments(e.target.checked)}
                      className="accent-emerald-400 w-4 h-4"
                    />
                  </label>

                  {rHasInstallments && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Вече платени</label>
                        <input
                          type="number"
                          min={0}
                          value={rPaidInst}
                          onChange={(e) => setRPaidInst(e.target.value)}
                          className="w-full rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Общо вноски</label>
                        <input
                          type="number"
                          min={1}
                          required={rHasInstallments}
                          placeholder="18"
                          value={rTotalInst}
                          onChange={(e) => setRTotalInst(e.target.value)}
                          className="w-full rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-xs text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm transition"
              >
                Добави в прогнозата
              </button>
            </form>
          </div>
        )}

        {/* ТАБ 2: ПЛАНИРАНИ БЪДЕЩИ СЪБИТИЯ */}
        {activeTab === 'plans' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-2.5">
              {plans.length === 0 ? (
                <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-8 text-center text-sm text-zinc-400">
                  Въведи очаквани пикови разходи или бонуси (напр. Каско, Почивка, Зимни гуми, Бонус), за да видиш ефекта им в графиката.
                </div>
              ) : (
                plans.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl bg-white/[0.03] border border-white/[0.07] px-5 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-violet-500/20 text-violet-300">
                          {formatYearMonthBg(p.year_month)}
                        </span>
                        <span className="text-sm font-medium text-white">{p.title}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          p.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {p.type === 'income' ? '+' : '-'}
                        {fmtEur(Number(p.amount_eur))}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeletePlan(p.id)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleAddPlan}
              className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <CalendarRange className="w-5 h-5 text-violet-400" />
                <h3 className="text-base font-semibold text-white">Планирай бъдещо перо</h3>
              </div>

              <div className="grid grid-cols-2 bg-white/[0.04] p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => setPType('expense')}
                  className={`py-2 rounded-xl text-xs font-semibold ${
                    pType === 'expense' ? 'bg-rose-500 text-white' : 'text-zinc-400'
                  }`}
                >
                  Планиран разход
                </button>
                <button
                  type="button"
                  onClick={() => setPType('income')}
                  className={`py-2 rounded-xl text-xs font-semibold ${
                    pType === 'income' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  Очакван приход
                </button>
              </div>

              <input
                type="text"
                required
                placeholder="Описание (напр. Каско Peugeot, Почивка Майорка)"
                value={pTitle}
                onChange={(e) => setPTitle(e.target.value)}
                className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Месец</label>
                  <input
                    type="month"
                    required
                    value={pMonth}
                    onChange={(e) => setPMonth(e.target.value)}
                    className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3 py-2.5 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Сума (€)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="600"
                    value={pAmount}
                    onChange={(e) => setPAmount(e.target.value)}
                    className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3 py-2.5 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={pCategoryId}
                  onChange={(e) => setPCategoryId(e.target.value)}
                  className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                >
                  <option value="">Категория (по избор)</option>
                  {catOptionsForPlan.map((c) => (
                    <option key={c.id} value={c.id}>
                      {catLabel(c)}
                    </option>
                  ))}
                </select>

                <select
                  value={pTagId}
                  onChange={(e) => setPTagId(e.target.value)}
                  className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                >
                  <option value="">#Таг (по избор)</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      #{t.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-violet-500 hover:bg-violet-400 text-white font-bold text-sm transition"
              >
                Добави в календара
              </button>
            </form>
          </div>
        )}

        {/* ТАБ 3: АРХИВ НА ПРИКЛЮЧЕНИТЕ МЕСЕЦИ */}
        {activeTab === 'closures' && (
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6">
            {closures.length === 0 ? (
              <p className="text-center text-sm text-zinc-400 py-8">
                Все още нямаш приключени месеци. Използвай бутона „Приключи месеца“ горе, за да свериш салдата и да запишеш официален край на месеца.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-zinc-400">
                      <th className="py-2.5">Месец</th>
                      <th className="py-2.5 text-right">Начало</th>
                      <th className="py-2.5 text-right">Приходи</th>
                      <th className="py-2.5 text-right">Разходи</th>
                      <th className="py-2.5 text-right">Инвестиции</th>
                      <th className="py-2.5 text-right">Крайно салдо</th>
                      <th className="py-2.5 text-right">Действие</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {closures.map((c) => (
                      <tr key={c.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 font-semibold text-white">
                          {formatYearMonthBg(c.year_month)}
                        </td>
                        <td className="py-3 text-right tabular-nums text-zinc-400">
                          {fmtEur(Number(c.opening_balance))}
                        </td>
                        <td className="py-3 text-right tabular-nums text-emerald-400">
                          {fmtEur(Number(c.total_income))}
                        </td>
                        <td className="py-3 text-right tabular-nums text-rose-400">
                          {fmtEur(Number(c.total_expense))}
                        </td>
                        <td className="py-3 text-right tabular-nums text-sky-400">
                          {fmtEur(Number(c.total_investments))}
                        </td>
                        <td className="py-3 text-right tabular-nums font-bold text-white">
                          {fmtEur(Number(c.closing_balance))}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteClosure(c.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                            title="Отключи месеца"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* МОДАЛ: ПРИКЛЮЧИ МЕСЕЦА + СВЕРКА НА САЛДА */}
      {showCloseModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowCloseModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmCloseMonth}
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#10131d] border border-white/[0.1] p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-400" />
                  Приключи месеца
                </h2>
                <p className="text-xs text-zinc-400">
                  Свери реалните салда и обнови Cash Flow прогнозата напред
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCloseModal(false)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-xs text-zinc-400 block mb-1.5">Кой месец приключваш?</label>
              <select
                value={closeTargetYm}
                onChange={(e) => setCloseTargetYm(e.target.value)}
                className="w-full rounded-2xl bg-[#161a26] border border-white/[0.1] px-3.5 py-2.5 text-sm text-white"
              >
                {closeMonthOptions.map((opt) => (
                  <option key={opt.ym} value={opt.ym}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Сверка на салда по сметки */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Сверка на реални наличности (€)</span>
                <span>Системно → Реално</span>
              </div>

              {accounts.map((acc) => {
                const sysVal = Number(acc.current_balance ?? 0);
                const realVal = parseFloat((realBalances[acc.id] ?? String(sysVal)).replace(',', '.'));
                const diff = isNaN(realVal) ? 0 : Math.round((realVal - sysVal) * 100) / 100;

                return (
                  <div
                    key={acc.id}
                    className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">{acc.name}</p>
                      <p className="text-xs text-zinc-400">Системно: {fmtEur(sysVal)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {Math.abs(diff) >= 0.01 && (
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            diff > 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {diff > 0 ? '+' : ''}
                          {fmtEur(diff)}
                        </span>
                      )}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={realBalances[acc.id] ?? ''}
                        onChange={(e) =>
                          setRealBalances((prev) => ({ ...prev, [acc.id]: e.target.value }))
                        }
                        className="w-28 text-right rounded-xl bg-white/[0.06] border border-white/[0.12] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                  </div>
                );
              })}

              {Math.abs(totalReconcileDiff) >= 0.01 && (
                <label className="flex items-center justify-between rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-200 cursor-pointer">
                  <span>
                    Запиши автоматична корекция ({totalReconcileDiff > 0 ? '+' : ''}
                    {fmtEur(totalReconcileDiff)}) за изравняване
                  </span>
                  <input
                    type="checkbox"
                    checked={applyAdjustments}
                    onChange={(e) => setApplyAdjustments(e.target.checked)}
                    className="accent-amber-400 w-4 h-4 shrink-0 ml-2"
                  />
                </label>
              )}
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-white/[0.04] px-4 py-3">
              <span className="text-xs text-zinc-400">Ново крайно салдо за старта на прогнозата</span>
              <span className="text-base font-bold text-emerald-400 tabular-nums">
                {fmtEur(totalCurrentBalance + (applyAdjustments ? totalReconcileDiff : 0))}
              </span>
            </div>

            <button
              type="submit"
              disabled={closingMonth}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm disabled:opacity-50 transition"
            >
              {closingMonth ? 'Приключване...' : `Приключи ${formatYearMonthBg(closeTargetYm)}`}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
