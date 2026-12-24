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
  SlidersHorizontal,
  Target,
  SkipForward,
  ChevronDown,
  FolderKanban,
  Link2,
  Pencil,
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
  CategoryBudget,
  MonthlyClosure,
  MonthlyClosureAccount,
  ProjectBudgetItem,
  RecurringOccurrence,
  RecurringRule,
  SavingsGoal,
  Tag,
  fmtEur,
} from '@/lib/types';
import PlanVsReality, { HistTxSimple } from '@/components/cashflow/PlanVsReality';
import SavingsGoalsPanel from '@/components/cashflow/SavingsGoalsPanel';
import AiCashflowCopilot, { CopilotAction } from '@/components/cashflow/AiCashflowCopilot';

const BG_MONTHS_SHORT = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

function toYearMonth(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function addMonths(base: Date, delta: number) {
  return new Date(base.getFullYear(), base.getMonth() + delta, 1);
}

function formatYearMonthBg(ym: string | null | undefined) {
  if (!ym) return '—';
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return `${BG_MONTHS_SHORT[m - 1]} ${y}`;
}

function clampDueDate(year: number, monthIndex: number, day: number) {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, day), lastDay);
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

interface HistTx extends HistTxSimple {
  recurring_rule_id: string | null;
}

export default function CashFlowPage() {
  const supabase = useMemo(() => createClient(), []);
  const [today, setToday] = useState<Date | null>(null);

  const [horizon, setHorizon] = useState<3 | 6 | 12>(6);
  const [activeTab, setActiveTab] = useState<'plan' | 'schedule' | 'projects' | 'goals' | 'closures'>('schedule');
  const [showMobileFull, setShowMobileFull] = useState(false);

  const [householdId, setHouseholdId] = useState('');
  const [variableOverride, setVariableOverride] = useState<number | null>(null);
  const [variableInput, setVariableInput] = useState('');

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [projectItems, setProjectItems] = useState<ProjectBudgetItem[]>([]);
  const [projectSpentMap, setProjectSpentMap] = useState<Record<string, number>>({});
  const [budgets, setBudgets] = useState<CategoryBudget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [occurrences, setOccurrences] = useState<RecurringOccurrence[]>([]);
  const [plans, setPlans] = useState<CashflowPlan[]>([]);
  const [closures, setClosures] = useState<MonthlyClosure[]>([]);
  const [closureAccounts, setClosureAccounts] = useState<MonthlyClosureAccount[]>([]);
  const [expandedClosureId, setExpandedClosureId] = useState<string | null>(null);
  const [histTxs, setHistTxs] = useState<HistTx[]>([]);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Модал за редакция на правило / кредит
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  const [erName, setErName] = useState('');
  const [erType, setErType] = useState<'expense' | 'income'>('expense');
  const [erAmount, setErAmount] = useState('');
  const [erDay, setErDay] = useState('15');
  const [erEndDate, setErEndDate] = useState('');
  const [erAccountId, setErAccountId] = useState('');
  const [erCategoryId, setErCategoryId] = useState('');
  const [erHasInstallments, setErHasInstallments] = useState(false);
  const [erTotalInst, setErTotalInst] = useState('');
  const [erPaidInst, setErPaidInst] = useState('0');
  const [savingRuleEdit, setSavingRuleEdit] = useState(false);

  // Модал за свързване (Match) на планирано събитие с вече въведена транзакция
  const [matchingPlan, setMatchingPlan] = useState<CashflowPlan | null>(null);

  // Форма: Ново правило / Кредит
  const [rName, setRName] = useState('');
  const [rType, setRType] = useState<'expense' | 'income'>('expense');
  const [rAmount, setRAmount] = useState('');
  const [rDay, setRDay] = useState('15');
  const [rAlreadyPassed, setRAlreadyPassed] = useState(false);
  const [rEndDate, setREndDate] = useState('');
  const [rAccountId, setRAccountId] = useState('');
  const [rCategoryId, setRCategoryId] = useState('');
  const [rHasInstallments, setRHasInstallments] = useState(false);
  const [rTotalInst, setRTotalInst] = useState('');
  const [rPaidInst, setRPaidInst] = useState('0');

  // Форма: Еднократно събитие
  const [pMonth, setPMonth] = useState('');
  const [pTitle, setPTitle] = useState('');
  const [pType, setPType] = useState<'expense' | 'income'>('expense');
  const [pAmount, setPAmount] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pTagId, setPTagId] = useState('');

  // Модал: Приключи месеца
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeTargetYm, setCloseTargetYm] = useState('');
  const [realBalances, setRealBalances] = useState<Record<string, string>>({});
  const [applyAdjustments, setApplyAdjustments] = useState(true);
  const [closingMonth, setClosingMonth] = useState(false);

  useEffect(() => {
    const now = new Date();
    setToday(now);
    setPMonth(toYearMonth(addMonths(now, 1)));
    setCloseTargetYm(toYearMonth(now));
    setRAlreadyPassed(15 < now.getDate());
  }, []);

  useEffect(() => {
    if (!today) return;
    let active = true;

    async function loadAll() {
      setLoading(true);
      const fourMonthsAgo = addMonths(today!, -3).toISOString();
      const curYm = toYearMonth(today!);
      const endYm12 = toYearMonth(addMonths(today!, 12));

      const [
        hhRes,
        accRes,
        catRes,
        tagRes,
        pItemsRes,
        budRes,
        goalRes,
        ruleRes,
        occRes,
        planRes,
        closRes,
        closAccRes,
        txRes,
      ] = await Promise.all([
        supabase.from('households').select('id, monthly_variable_budget').limit(1).single(),
        supabase.from('account_balances').select('*').eq('is_archived', false).order('name'),
        supabase.from('categories').select('*').eq('is_archived', false).order('sort_order'),
        supabase.from('tags').select('*').order('name'),
        supabase.from('project_budget_items').select('*').order('planned_month'),
        supabase.from('category_budgets').select('*'),
        supabase.from('savings_goals').select('*').order('is_completed').order('deadline'),
        supabase.from('recurring_rules').select('*').order('is_active', { ascending: false }).order('day_of_month'),
        supabase
          .from('recurring_occurrences')
          .select('*')
          .gte('year_month', curYm)
          .lte('year_month', endYm12)
          .order('due_date'),
        supabase.from('cashflow_plans').select('*').order('year_month'),
        supabase.from('monthly_closures').select('*').order('year_month', { ascending: false }),
        supabase.from('monthly_closure_accounts').select('*'),
        supabase
          .from('transactions')
          .select(
            'id, occurred_at, type, amount_eur, category_id, note, recurring_rule_id, transaction_tags(tag_id, tags(name, is_project))'
          )
          .gte('occurred_at', fourMonthsAgo)
          .in('type', ['expense', 'income'])
          .order('occurred_at', { ascending: false })
          .limit(3000),
      ]);

      if (!active) return;

      const hhId = hhRes.data?.id ?? '';
      if (hhRes.data) {
        setHouseholdId(hhId);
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
      const loadedTags = (tagRes.data ?? []) as Tag[];
      setTags(loadedTags);
      if (pItemsRes.data) setProjectItems(pItemsRes.data as ProjectBudgetItem[]);
      if (budRes.data) setBudgets(budRes.data as CategoryBudget[]);
      if (goalRes.data) setGoals(goalRes.data as SavingsGoal[]);
      const loadedRules = (ruleRes.data ?? []) as RecurringRule[];
      setRules(loadedRules);
      let loadedOccs = (occRes.data ?? []) as RecurringOccurrence[];
      if (planRes.data) setPlans(planRes.data as CashflowPlan[]);
      if (closRes.data) setClosures(closRes.data as MonthlyClosure[]);
      if (closAccRes.data) setClosureAccounts(closAccRes.data as MonthlyClosureAccount[]);
      if (txRes.data) setHistTxs(txRes.data as unknown as HistTx[]);

      // Авто-генериране на липсващи падежи за 12 месеца
      if (hhId && loadedRules.length > 0) {
        const existingSet = new Set(loadedOccs.map((o) => `${o.recurring_rule_id}|${o.year_month}`));
        const toInsert: Record<string, unknown>[] = [];

        for (const r of loadedRules) {
          if (!r.is_active) continue;
          let rem = r.total_installments != null ? Math.max(0, r.total_installments - (r.paid_installments ?? 0)) : null;

          for (let i = 0; i < 12; i++) {
            const d = addMonths(today!, i);
            const ym = toYearMonth(d);
            const dueDate = clampDueDate(d.getFullYear(), d.getMonth(), r.day_of_month);

            if (r.start_date && r.start_date.slice(0, 7) > ym) continue;
            if (r.end_date && dueDate > r.end_date) break;
            if (rem !== null && rem <= 0) break;

            const key = `${r.id}|${ym}`;
            if (!existingSet.has(key)) {
              const alreadyPaid = i === 0 && r.last_paid_month === ym;
              toInsert.push({
                household_id: hhId,
                recurring_rule_id: r.id,
                due_date: dueDate,
                year_month: ym,
                expected_amount: Number(r.amount_eur),
                status: alreadyPaid ? 'paid' : 'scheduled',
              });
            }
            if (rem !== null) rem--;
          }
        }

        if (toInsert.length > 0) {
          await supabase
            .from('recurring_occurrences')
            .upsert(toInsert, { onConflict: 'recurring_rule_id,due_date', ignoreDuplicates: true });
          const { data: refreshed } = await supabase
            .from('recurring_occurrences')
            .select('*')
            .gte('year_month', curYm)
            .lte('year_month', endYm12)
            .order('due_date');
          if (refreshed) loadedOccs = refreshed as RecurringOccurrence[];
        }
      }
      if (active) setOccurrences(loadedOccs);

      // Реално похарченото по активни проекти
      const activeProjectIds = loadedTags.filter((t) => t.is_project && t.status !== 'completed').map((t) => t.id);
      if (activeProjectIds.length > 0) {
        const { data: links } = await supabase
          .from('transaction_tags')
          .select('tag_id, transaction_id')
          .in('tag_id', activeProjectIds);

        const uniqueTxIds = Array.from(new Set((links ?? []).map((l) => l.transaction_id)));
        const txMap = new Map<string, number>();
        for (let i = 0; i < uniqueTxIds.length; i += 200) {
          const { data } = await supabase
            .from('transactions')
            .select('id, type, amount_eur')
            .in('id', uniqueTxIds.slice(i, i + 200));
          for (const row of data ?? []) {
            if (row.type === 'expense') txMap.set(row.id, Number(row.amount_eur));
          }
        }
        const spentObj: Record<string, number> = {};
        for (const l of links ?? []) {
          const amt = txMap.get(l.transaction_id);
          if (amt != null) spentObj[l.tag_id] = (spentObj[l.tag_id] ?? 0) + amt;
        }
        if (active) setProjectSpentMap(spentObj);
      }

      if (active) setLoading(false);
    }

    loadAll();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, reloadKey, supabase]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const ruleById = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);
  const currentYm = today ? toYearMonth(today) : '';
  const currentMonthLabel = today
    ? today.toLocaleDateString('bg-BG', { month: 'long', year: 'numeric' })
    : '...';

  const totalCurrentBalance = useMemo(
    () => accounts.reduce((s, a) => s + Number(a.current_balance ?? 0), 0),
    [accounts]
  );

  const projects = useMemo(
    () => tags.filter((t) => t.is_project && t.status !== 'completed'),
    [tags]
  );

  const matchedPlanTxIds = useMemo(() => {
    const s = new Set<string>();
    for (const p of plans) {
      if (p.transaction_id) s.add(p.transaction_id);
    }
    return s;
  }, [plans]);

  const fixedCatIds = useMemo(() => {
    const s = new Set<string>();
    for (const r of rules) {
      if (r.is_active && r.type === 'expense' && r.category_id) {
        s.add(r.category_id);
        const c = catById.get(r.category_id);
        if (c?.parent_id) s.add(c.parent_id);
      }
    }
    return s;
  }, [rules, catById]);

  // Помощник за показване на категорията (икона + Родител › Подкатегория)
  function renderCatBadge(categoryId: string | null | undefined) {
    if (!categoryId) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.04] text-[10px] text-zinc-500">
          Без категория
        </span>
      );
    }
    const cat = catById.get(categoryId);
    if (!cat) return null;
    const parent = cat.parent_id ? catById.get(cat.parent_id) : null;
    const icon = parent ? parent.icon : cat.icon;
    const color = parent ? parent.color : cat.color;
    const label = parent ? `${parent.name} › ${cat.name}` : cat.name;

    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border"
        style={{
          backgroundColor: `${color}18`,
          borderColor: `${color}38`,
          color: '#e4e4e7',
        }}
      >
        <span>{icon}</span>
        <span className="truncate max-w-[165px]">{label}</span>
      </span>
    );
  }

  function catLabel(c: Category) {
    const parent = c.parent_id ? catById.get(c.parent_id) : null;
    return parent ? `${parent.icon} ${parent.name} → ${c.name}` : `${c.icon} ${c.name}`;
  }

  const variableStats = useMemo(() => {
    if (!today) return { autoAvg: 0, limitsBase: 0, currentMonthSpent: 0 };

    const curYm = toYearMonth(today);
    const prev3Yms = new Set([
      toYearMonth(addMonths(today, -1)),
      toYearMonth(addMonths(today, -2)),
      toYearMonth(addMonths(today, -3)),
    ]);

    const monthlyTotals = new Map<string, number>();
    let currentMonthSpent = 0;

    for (const tx of histTxs) {
      if (tx.type !== 'expense' || tx.recurring_rule_id) continue;
      if (matchedPlanTxIds.has(tx.id)) continue;

      const tagsList = tx.transaction_tags ?? [];
      if (tagsList.some((x) => (x.tags?.name ?? '').toLowerCase() === 'еднократен' || x.tags?.is_project)) {
        continue;
      }

      const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      if (cat?.is_investment || parent?.is_investment) continue;
      if (tx.category_id && (fixedCatIds.has(tx.category_id) || (parent && fixedCatIds.has(parent.id)))) {
        continue;
      }

      const ym = toYearMonth(new Date(tx.occurred_at));
      const amt = Number(tx.amount_eur);
      if (ym === curYm) currentMonthSpent += amt;
      else if (prev3Yms.has(ym)) monthlyTotals.set(ym, (monthlyTotals.get(ym) ?? 0) + amt);
    }

    const sumPrev3 = Array.from(monthlyTotals.values()).reduce((s, v) => s + v, 0);
    const autoAvg = Math.max(0, Math.round(sumPrev3 / Math.max(1, monthlyTotals.size)));

    let limitsBase = 0;
    for (const b of budgets) {
      if (b.year_month !== 'DEFAULT') continue;
      const cat = catById.get(b.category_id);
      if (!cat || cat.is_investment || fixedCatIds.has(cat.id)) continue;
      limitsBase += Number(b.limit_eur);
    }

    return {
      autoAvg,
      limitsBase: Math.round(limitsBase),
      currentMonthSpent: Math.max(0, Math.round(currentMonthSpent)),
    };
  }, [today, histTxs, catById, fixedCatIds, budgets, matchedPlanTxIds]);

  // Изчислява променливите разходи за конкретен месец (вкл. сезонни корекции за зимни сметки)
  function getVariableBudgetForMonth(ym: string) {
    if (variableOverride != null) return variableOverride;

    const defaults = new Map<string, number>();
    const monthOvs = new Map<string, number>();
    for (const b of budgets) {
      const cat = catById.get(b.category_id);
      if (!cat || cat.is_investment || fixedCatIds.has(cat.id)) continue;
      if (b.year_month === 'DEFAULT') defaults.set(b.category_id, Number(b.limit_eur));
      if (b.year_month === ym) monthOvs.set(b.category_id, Number(b.limit_eur));
    }

    const allIds = new Set([...defaults.keys(), ...monthOvs.keys()]);
    if (allIds.size > 0) {
      let sum = 0;
      for (const id of allIds) sum += monthOvs.get(id) ?? defaults.get(id) ?? 0;
      return Math.round(sum);
    }
    return variableStats.autoAvg;
  }

  const effectiveVariableMonthly = getVariableBudgetForMonth(currentYm);

  const projectCashflowEntries = useMemo(() => {
    const entries: { ym: string; label: string; amount: number; projectId: string }[] = [];

    for (const proj of projects) {
      const itemsForProj = projectItems.filter(
        (it) => it.tag_id === proj.id && it.include_in_cashflow !== false && it.planned_month
      );

      if (itemsForProj.length > 0 && proj.include_in_cashflow) {
        for (const it of itemsForProj) {
          entries.push({
            ym: it.planned_month!,
            label: `#${proj.name}: ${it.title}`,
            amount: Number(it.amount_eur),
            projectId: proj.id,
          });
        }
      } else if (proj.include_in_cashflow && proj.cashflow_month && proj.budget_eur != null) {
        const spent = projectSpentMap[proj.id] ?? 0;
        const remaining = Math.max(0, Math.round((Number(proj.budget_eur) - spent) * 100) / 100);
        if (remaining > 0) {
          entries.push({
            ym: proj.cashflow_month,
            label: `#${proj.name}`,
            amount: remaining,
            projectId: proj.id,
          });
        }
      }
    }
    return entries;
  }, [projects, projectItems, projectSpentMap]);

  const projection = useMemo(() => {
    if (!today) return [];

    const rows: {
      ym: string;
      label: string;
      isCurrent: boolean;
      opening: number;
      income: number;
      fixedExpense: number;
      projectsAndPlans: number;
      variableExpense: number;
      net: number;
      closing: number;
      finishingLoans: string[];
      badges: string[];
    }[] = [];

    let runningBalance = totalCurrentBalance;

    const lastScheduledYmByRule = new Map<string, string>();
    for (const occ of occurrences) {
      if (occ.status !== 'scheduled') continue;
      const r = ruleById.get(occ.recurring_rule_id);
      if (!r || (!r.total_installments && !r.end_date)) continue;
      const prev = lastScheduledYmByRule.get(r.id);
      if (!prev || occ.year_month > prev) lastScheduledYmByRule.set(r.id, occ.year_month);
    }

    for (let i = 0; i < horizon; i++) {
      const mDate = addMonths(today, i);
      const ym = toYearMonth(mDate);
      const isCurrent = i === 0;
      const opening = runningBalance;

      let income = 0;
      let fixedExpense = 0;
      let projectsAndPlans = 0;
      const finishingLoans: string[] = [];
      const badges: string[] = [];

      for (const occ of occurrences) {
        if (occ.year_month !== ym || occ.status !== 'scheduled') continue;
        const rule = ruleById.get(occ.recurring_rule_id);
        if (!rule || !rule.is_active) continue;

        if (rule.type === 'income') income += Number(occ.expected_amount);
        else fixedExpense += Number(occ.expected_amount);

        if (lastScheduledYmByRule.get(rule.id) === ym && i < horizon - 1) {
          finishingLoans.push(rule.name);
        }
      }

      for (const pe of projectCashflowEntries) {
        if (pe.ym !== ym) continue;
        projectsAndPlans += pe.amount;
        badges.push(pe.label);
      }

      // Само НЕПЛАТЕНИТЕ (status === 'planned') събития влизат в прогнозата -> НУЛА двойно броене!
      for (const p of plans) {
        if (p.year_month !== ym) continue;
        if (p.status === 'paid' || p.status === 'skipped') continue;
        if (p.type === 'income') {
          income += Number(p.amount_eur);
          badges.push(`+${p.title}`);
        } else {
          projectsAndPlans += Number(p.amount_eur);
          badges.push(p.title);
        }
      }

      const monthVarBudget = getVariableBudgetForMonth(ym);
      const variableExpense = isCurrent
        ? Math.max(0, monthVarBudget - variableStats.currentMonthSpent)
        : monthVarBudget;

      const net = income - fixedExpense - projectsAndPlans - variableExpense;
      const closing = opening + net;
      runningBalance = closing;

      rows.push({
        ym,
        label: formatYearMonthBg(ym),
        isCurrent,
        opening: Math.round(opening),
        income: Math.round(income),
        fixedExpense: Math.round(fixedExpense),
        projectsAndPlans: Math.round(projectsAndPlans),
        variableExpense: Math.round(variableExpense),
        net: Math.round(net),
        closing: Math.round(closing),
        finishingLoans,
        badges,
      });
    }

    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    today,
    horizon,
    occurrences,
    ruleById,
    projectCashflowEntries,
    plans,
    totalCurrentBalance,
    variableOverride,
    budgets,
    variableStats.autoAvg,
    variableStats.currentMonthSpent,
  ]);

  const currentMonthOccurrences = useMemo(
    () => occurrences.filter((o) => o.year_month === currentYm),
    [occurrences, currentYm]
  );

  const currentMonthPlans = useMemo(
    () => plans.filter((p) => p.year_month === currentYm),
    [plans, currentYm]
  );

  const minPoint = useMemo(() => {
    if (projection.length === 0) return null;
    return projection.reduce((min, row) => (row.closing < min.closing ? row : min), projection[0]);
  }, [projection]);

  const endPoint = projection.length > 0 ? projection[projection.length - 1] : null;

  const copilotContext = useMemo(
    () => ({
      today: today ? today.toISOString().slice(0, 10) : '',
      currentYm,
      totalCurrentBalance: Math.round(totalCurrentBalance),
      effectiveVariableMonthly,
      categories: categories.map((c) => ({ id: c.id, name: c.name, type: c.type })),
      accounts: accounts.map((a) => ({ id: a.id, name: a.name, balance: Number(a.current_balance ?? 0) })),
      activeRules: rules.filter((r) => r.is_active).map((r) => ({
        name: r.name,
        type: r.type,
        amount_eur: Number(r.amount_eur),
        day_of_month: r.day_of_month,
        total_installments: r.total_installments,
        paid_installments: r.paid_installments,
      })),
      projects: projects.map((p) => ({
        name: p.name,
        budget_eur: p.budget_eur,
        include_in_cashflow: p.include_in_cashflow,
        cashflow_month: p.cashflow_month,
      })),
      forecast: projection.map((row) => ({
        ym: row.ym,
        opening: row.opening,
        income: row.income,
        fixed: row.fixedExpense,
        projectsAndPlans: row.projectsAndPlans,
        variable: row.variableExpense,
        closing: row.closing,
      })),
    }),
    [today, currentYm, totalCurrentBalance, effectiveVariableMonthly, categories, accounts, rules, projects, projection]
  );

  async function handleExecuteCopilotActions(actions: CopilotAction[]) {
    if (!householdId) return;
    for (const a of actions) {
      if (a.kind === 'add_plan') {
        await supabase.from('cashflow_plans').insert({
          household_id: householdId,
          year_month: a.year_month,
          title: a.title,
          type: a.type,
          amount_eur: a.amount_eur,
          category_id: a.category_id ?? null,
          is_one_off: true,
          status: 'planned',
        });
      } else if (a.kind === 'add_rule') {
        await supabase.from('recurring_rules').insert({
          household_id: householdId,
          name: a.name,
          type: a.type,
          amount_eur: a.amount_eur,
          day_of_month: Math.min(31, Math.max(1, a.day_of_month || 1)),
          total_installments: a.total_installments ?? null,
          paid_installments: a.paid_installments ?? 0,
          start_date: (today ?? new Date()).toISOString().slice(0, 10),
          end_date: a.end_date ?? null,
          category_id: a.category_id ?? null,
          account_id: a.account_id ?? accounts[0]?.id ?? null,
          last_paid_month: a.already_passed_this_month ? currentYm : null,
          is_active: true,
        });
      } else if (a.kind === 'set_variable_budget') {
        await supabase
          .from('households')
          .update({ monthly_variable_budget: a.amount_eur })
          .eq('id', householdId);
        setVariableOverride(a.amount_eur);
        setVariableInput(String(a.amount_eur));
      } else if (a.kind === 'create_project') {
        const clean = a.name.trim().replace(/^#/, '');
        await supabase.from('tags').upsert(
          {
            household_id: householdId,
            name: clean,
            tag_type: a.tag_type ?? 'trip',
            color: '#8b5cf6',
            is_active: true,
            is_project: true,
            budget_eur: a.budget_eur,
            include_in_cashflow: true,
            cashflow_month: a.cashflow_month,
            status: 'active',
          },
          { onConflict: 'household_id,name' }
        );
      }
    }
    notify(`Приложени са ${actions.length} AI действия!`);
    setReloadKey((k) => k + 1);
  }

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
      notify(val === null ? 'Върната е автоматичната база.' : 'Симулационният бюджет е обновен.');
    }
  }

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
      end_date: rEndDate || null,
      last_paid_month: rAlreadyPassed ? currentYm : null,
      is_active: totalInst ? paidInst < totalInst : true,
    });

    if (error) return alert('Грешка: ' + error.message);

    setRName('');
    setRAmount('');
    setREndDate('');
    setRHasInstallments(false);
    setRTotalInst('');
    setRPaidInst('0');
    notify('Правилото е добавено в графика.');
    setReloadKey((k) => k + 1);
  }

  async function handlePayOccurrence(occ: RecurringOccurrence) {
    const rule = ruleById.get(occ.recurring_rule_id);
    if (!rule || !householdId) return;

    const targetAccountId = rule.account_id ?? accounts[0]?.id;
    if (!targetAccountId) return alert('Няма налична сметка.');

    const nextInst = rule.total_installments != null ? (rule.paid_installments ?? 0) + 1 : null;
    const noteText =
      nextInst != null ? `${rule.name} ${nextInst}/${rule.total_installments}` : rule.name;

    if (!confirm(`Да запиша ли транзакция "${noteText}" (${fmtEur(Number(occ.expected_amount))})?`)) {
      return;
    }

    const { data: userRes } = await supabase.auth.getUser();
    const { data: createdTx, error: txErr } = await supabase
      .from('transactions')
      .insert({
        household_id: householdId,
        occurred_at: new Date().toISOString(),
        type: rule.type,
        amount_eur: Number(occ.expected_amount),
        account_id: targetAccountId,
        category_id: rule.category_id,
        note: noteText,
        recurring_rule_id: rule.id,
        created_by: userRes.user?.id ?? null,
      })
      .select('id')
      .single();

    if (txErr) return alert('Грешка: ' + txErr.message);

    await supabase
      .from('recurring_occurrences')
      .update({ status: 'paid', transaction_id: createdTx?.id ?? null })
      .eq('id', occ.id);

    const ruleUpdates: Record<string, unknown> = { last_paid_month: occ.year_month };
    if (nextInst != null && rule.total_installments != null) {
      ruleUpdates.paid_installments = nextInst;
      if (nextInst >= rule.total_installments) ruleUpdates.is_active = false;
    }
    await supabase.from('recurring_rules').update(ruleUpdates).eq('id', rule.id);

    notify(`Отчетено: ${noteText}`);
    setReloadKey((k) => k + 1);
  }

  async function handleSkipOccurrence(occ: RecurringOccurrence) {
    const nextStatus = occ.status === 'skipped' ? 'scheduled' : 'skipped';
    await supabase.from('recurring_occurrences').update({ status: nextStatus }).eq('id', occ.id);
    notify(nextStatus === 'skipped' ? 'Отбелязано като минало.' : 'Върнато в прогнозата.');
    setReloadKey((k) => k + 1);
  }

  // ПЛАТИ ПЛАНИРАНО СЪБИТИЕ (създава транзакция, свързва я и го маркира като paid)
  async function handlePayPlan(plan: CashflowPlan) {
    if (!householdId) return;
    const defaultAcc = accounts[0]?.id;
    if (!defaultAcc) return alert('Няма налична сметка.');
    if (
      !confirm(
        `Да запиша ли "${plan.title}" (${fmtEur(Number(plan.amount_eur))}) като реална транзакция и да го отчета в Cash Flow?`
      )
    ) {
      return;
    }

    const { data: userRes } = await supabase.auth.getUser();
    const { data: tx, error } = await supabase
      .from('transactions')
      .insert({
        household_id: householdId,
        occurred_at: new Date().toISOString(),
        type: plan.type,
        amount_eur: Number(plan.amount_eur),
        account_id: defaultAcc,
        category_id: plan.category_id,
        note: plan.title,
        created_by: userRes.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error || !tx) return alert('Грешка: ' + (error?.message ?? ''));

    if (plan.tag_id) {
      await supabase.from('transaction_tags').insert({ transaction_id: tx.id, tag_id: plan.tag_id });
    }

    await supabase
      .from('cashflow_plans')
      .update({ status: 'paid', transaction_id: tx.id })
      .eq('id', plan.id);

    notify(`Платено и свързано: ${plan.title}`);
    setReloadKey((k) => k + 1);
  }

  // СВЪРЖИ (MATCH) ПЛАНИРАНО СЪБИТИЕ С ВЕЧЕ ВЪВЕДЕНА ТРАНЗАКЦИЯ
  async function handleMatchPlanToTx(plan: CashflowPlan, txId: string) {
    const { error } = await supabase
      .from('cashflow_plans')
      .update({ status: 'paid', transaction_id: txId })
      .eq('id', plan.id);
    if (error) return alert('Грешка: ' + error.message);
    setMatchingPlan(null);
    notify(`"${plan.title}" е свързано с реалната транзакция!`);
    setReloadKey((k) => k + 1);
  }

  async function handleTogglePlanStatus(plan: CashflowPlan) {
    const nextStatus = plan.status === 'planned' || !plan.status ? 'skipped' : 'planned';
    await supabase
      .from('cashflow_plans')
      .update({ status: nextStatus, transaction_id: nextStatus === 'planned' ? null : plan.transaction_id })
      .eq('id', plan.id);
    notify(nextStatus === 'skipped' ? 'Отбелязано като минало.' : 'Върнато в прогнозата.');
    setReloadKey((k) => k + 1);
  }

  async function handleToggleRule(rule: RecurringRule) {
    await supabase.from('recurring_rules').update({ is_active: !rule.is_active }).eq('id', rule.id);
    setReloadKey((k) => k + 1);
  }

  async function handleDeleteRule(id: string) {
    if (!confirm('Да изтрия ли правилото и бъдещия му график?')) return;
    await supabase.from('recurring_rules').delete().eq('id', id);
    notify('Правилото е изтрито.');
    setReloadKey((k) => k + 1);
  }

  async function handleToggleProjectInCf(proj: Tag, include: boolean, month: string | null) {
    const nextMonth = include
      ? month || proj.cashflow_month || toYearMonth(addMonths(today ?? new Date(), 1))
      : proj.cashflow_month;
    await supabase
      .from('tags')
      .update({ include_in_cashflow: include, cashflow_month: nextMonth })
      .eq('id', proj.id);
    notify(include ? `#${proj.name} е включен в Cash Flow.` : `#${proj.name} е изваден.`);
    setReloadKey((k) => k + 1);
  }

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
      status: 'planned',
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

  function openCloseMonthModal() {
    const initial: Record<string, string> = {};
    for (const acc of accounts) {
      initial[acc.id] = Number(acc.current_balance ?? 0).toFixed(2);
    }
    setRealBalances(initial);
    setApplyAdjustments(true);
    setShowCloseModal(true);
  }

  async function handleConfirmCloseMonth(e: React.FormEvent) {
    e.preventDefault();
    if (!householdId || !closeTargetYm) return;

    setClosingMonth(true);
    const [yr, mo] = closeTargetYm.split('-').map(Number);
    const startIso = new Date(yr, mo - 1, 1).toISOString();
    const endIso = new Date(yr, mo, 1).toISOString();

    let totalAdjustmentDiff = 0;
    const adjRows: Record<string, unknown>[] = [];
    const accSnapshots: { account_id: string; closing: number; diff: number }[] = [];
    const { data: userRes } = await supabase.auth.getUser();

    const adjDate =
      closeTargetYm === currentYm
        ? new Date().toISOString()
        : new Date(yr, mo, 0, 23, 55, 0).toISOString();

    for (const acc of accounts) {
      const sysVal = Number(acc.current_balance ?? 0);
      const realVal = parseFloat((realBalances[acc.id] ?? String(sysVal)).replace(',', '.'));
      const finalAccVal = isNaN(realVal) ? sysVal : realVal;
      const diff = Math.round((finalAccVal - sysVal) * 100) / 100;

      accSnapshots.push({
        account_id: acc.id,
        closing: applyAdjustments ? finalAccVal : sysVal,
        diff: applyAdjustments ? diff : 0,
      });

      if (applyAdjustments && Math.abs(diff) >= 0.01) {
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
        alert('Грешка: ' + adjErr.message);
        setClosingMonth(false);
        return;
      }
    }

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

    const { data: closureRow, error: closeErr } = await supabase
      .from('monthly_closures')
      .upsert(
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
      )
      .select('id')
      .single();

    if (closeErr || !closureRow) {
      setClosingMonth(false);
      return alert('Грешка: ' + (closeErr?.message ?? ''));
    }

    const prevAccMap = new Map<string, number>();
    if (prevClosure) {
      for (const ca of closureAccounts) {
        if (ca.closure_id === prevClosure.id) prevAccMap.set(ca.account_id, Number(ca.closing_balance));
      }
    }

    const snapPayload = accSnapshots.map((s) => ({
      closure_id: closureRow.id,
      household_id: householdId,
      account_id: s.account_id,
      opening_balance: prevAccMap.get(s.account_id) ?? 0,
      closing_balance: Math.round(s.closing * 100) / 100,
      reconciled_diff: s.diff,
    }));

    await supabase
      .from('monthly_closure_accounts')
      .upsert(snapPayload, { onConflict: 'closure_id,account_id' });

    setClosingMonth(false);
    setShowCloseModal(false);
    notify(`Месец ${formatYearMonthBg(closeTargetYm)} е приключен!`);
    setReloadKey((k) => k + 1);
  }

  async function handleDeleteClosure(id: string) {
    if (!confirm('Да отключа ли този месец?')) return;
    await supabase.from('monthly_closures').delete().eq('id', id);
    notify('Месецът е отключен.');
    setReloadKey((k) => k + 1);
  }

  // Кандидат-транзакции за модала "Свържи (Match)" — сортирани по близост до сумата
  const matchCandidates = useMemo(() => {
    if (!matchingPlan) return [];
    const targetAmt = Number(matchingPlan.amount_eur);
    return histTxs
      .filter((tx) => tx.type === matchingPlan.type && !matchedPlanTxIds.has(tx.id))
      .sort((a, b) => Math.abs(Number(a.amount_eur) - targetAmt) - Math.abs(Number(b.amount_eur) - targetAmt))
      .slice(0, 20);
  }, [matchingPlan, histTxs, matchedPlanTxIds]);

  const closeMonthOptions = useMemo(() => {
    if (!today) return [];
    return [0, -1, -2].map((delta) => {
      const ym = toYearMonth(addMonths(today, delta));
      return { ym, label: formatYearMonthBg(ym) };
    });
  }, [today]);

  const totalReconcileDiff = useMemo(() => {
    let diff = 0;
    for (const acc of accounts) {
      const sysVal = Number(acc.current_balance ?? 0);
      const realVal = parseFloat((realBalances[acc.id] ?? String(sysVal)).replace(',', '.'));
      if (!isNaN(realVal)) diff += realVal - sysVal;
    }
    return Math.round(diff * 100) / 100;
  }, [accounts, realBalances]);

  function openEditRuleModal(r: RecurringRule) {
    setEditingRule(r);
    setErName(r.name);
    setErType(r.type);
    setErAmount(String(r.amount_eur));
    setErDay(String(r.day_of_month));
    setErEndDate(r.end_date ?? '');
    setErAccountId(r.account_id ?? '');
    setErCategoryId(r.category_id ?? '');
    setErHasInstallments(r.total_installments != null && r.total_installments > 0);
    setErTotalInst(r.total_installments != null ? String(r.total_installments) : '');
    setErPaidInst(String(r.paid_installments ?? 0));
  }

  async function handleSaveEditRule(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRule) return;
    const amt = parseFloat(erAmount.replace(',', '.'));
    const dayNum = Math.min(31, Math.max(1, parseInt(erDay, 10) || 1));
    if (!erName.trim() || !amt || amt <= 0) return;

    setSavingRuleEdit(true);
    const totalInst =
      erType === 'expense' && erHasInstallments ? Math.max(1, parseInt(erTotalInst, 10) || 1) : null;
    const paidInst =
      erType === 'expense' && erHasInstallments ? Math.max(0, parseInt(erPaidInst, 10) || 0) : 0;

    const { error } = await supabase
      .from('recurring_rules')
      .update({
        name: erName.trim(),
        type: erType,
        amount_eur: Math.round(amt * 100) / 100,
        day_of_month: dayNum,
        end_date: erEndDate || null,
        account_id: erAccountId || null,
        category_id: erCategoryId || null,
        total_installments: totalInst,
        paid_installments: paidInst,
      })
      .eq('id', editingRule.id);

    if (error) {
      alert('Грешка при редакция: ' + error.message);
      setSavingRuleEdit(false);
      return;
    }

    // Обновяваме и бъдещите неплатени падежи (scheduled), ако сумата или денят са променени
    const scheduledForRule = occurrences.filter(
      (o) => o.recurring_rule_id === editingRule.id && o.status === 'scheduled'
    );
    if (
      scheduledForRule.length > 0 &&
      (Math.abs(Number(editingRule.amount_eur) - amt) >= 0.005 || editingRule.day_of_month !== dayNum)
    ) {
      await Promise.all(
        scheduledForRule.map((occ) => {
          const [y, m] = occ.year_month.split('-').map(Number);
          const nextDue = y && m ? clampDueDate(y, m - 1, dayNum) : occ.due_date;
          return supabase
            .from('recurring_occurrences')
            .update({
              expected_amount: Math.round(amt * 100) / 100,
              due_date: nextDue,
            })
            .eq('id', occ.id);
        })
      );
    }

    setSavingRuleEdit(false);
    setEditingRule(null);
    notify('Правилото е обновено.');
    setReloadKey((k) => k + 1);
  }

  const pendingMobileOccurrences = currentMonthOccurrences.filter((o) => o.status === 'scheduled');
  const pendingMobilePlans = currentMonthPlans.filter((p) => !p.status || p.status === 'planned');

  return (
    <div className="space-y-5 w-full min-w-0">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">Cash Flow</h1>
            {toast && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
                <Check className="w-3 h-3" /> {toast}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-zinc-400">
            Прогноза, падежи, проекти и План vs. Реалност
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded-2xl p-1">
            {([3, 6, 12] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  horizon === h ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {h}м
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openCloseMonthModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-zinc-950 font-bold text-xs shadow-lg shadow-emerald-500/20 transition"
          >
            <Lock className="w-3.5 h-3.5" />
            Приключи
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* МОБИЛЕН CASH FLOW LITE (iPhone: 0 хоризонтален скрол)    */}
      {/* ======================================================== */}
      <div className="md:hidden space-y-4">
        {/* 2x2 KPI карти */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
            <p className="text-[11px] text-zinc-400">Наличност</p>
            <p className="mt-1 text-lg font-bold text-white tabular-nums">{fmtEur(totalCurrentBalance)}</p>
          </div>
          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
            <p className="text-[11px] text-zinc-400">След {horizon} мес.</p>
            <p
              className={`mt-1 text-lg font-bold tabular-nums ${
                endPoint && endPoint.closing >= totalCurrentBalance ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {endPoint ? fmtEur(endPoint.closing) : '—'}
            </p>
          </div>
          <div
            className={`rounded-2xl border p-3.5 ${
              minPoint && minPoint.closing < 0
                ? 'bg-rose-500/10 border-rose-500/30'
                : 'bg-white/[0.03] border-white/[0.07]'
            }`}
          >
            <p className="text-[11px] text-zinc-400">Минимум ({minPoint?.label})</p>
            <p
              className={`mt-1 text-lg font-bold tabular-nums ${
                minPoint && minPoint.closing < 0 ? 'text-rose-400' : 'text-white'
              }`}
            >
              {minPoint ? fmtEur(minPoint.closing) : '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
            <p className="text-[11px] text-zinc-400">Базови / мес.</p>
            <p className="mt-1 text-lg font-bold text-sky-400 tabular-nums">
              {fmtEur(effectiveVariableMonthly)}
            </p>
          </div>
        </div>

        {/* Предстоящи действия този месец */}
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Предстои този месец</h2>
            <span className="text-[11px] text-zinc-400">
              {pendingMobileOccurrences.length + pendingMobilePlans.length} бр.
            </span>
          </div>

          {pendingMobileOccurrences.length === 0 && pendingMobilePlans.length === 0 ? (
            <p className="text-xs text-emerald-400 flex items-center gap-1.5 py-1">
              <CheckCircle2 className="w-4 h-4" /> Всички падежи и събития за месеца са отчетени!
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {pendingMobileOccurrences.map((occ) => {
                const rule = ruleById.get(occ.recurring_rule_id);
                if (!rule) return null;
                return (
                  <div key={occ.id} className="py-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{rule.name}</p>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="text-[10px] text-zinc-400">
                            {occ.due_date.slice(8, 10)}.{occ.due_date.slice(5, 7)}
                          </span>
                          {renderCatBadge(rule.category_id)}
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold tabular-nums shrink-0 ${
                          rule.type === 'income' ? 'text-emerald-400' : 'text-white'
                        }`}
                      >
                        {rule.type === 'income' ? '+' : '-'}
                        {fmtEur(Number(occ.expected_amount))}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handlePayOccurrence(occ)}
                        className="flex-1 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-semibold"
                      >
                        {rule.type === 'income' ? 'Запиши' : 'Плати'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSkipOccurrence(occ)}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.06] text-zinc-300 text-xs"
                      >
                        Минало е
                      </button>
                    </div>
                  </div>
                );
              })}

              {pendingMobilePlans.map((plan) => (
                <div key={plan.id} className="py-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{plan.title}</p>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        {renderCatBadge(plan.category_id)}
                      </div>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums shrink-0 ${
                        plan.type === 'income' ? 'text-emerald-400' : 'text-violet-300'
                      }`}
                    >
                      {plan.type === 'income' ? '+' : '-'}
                      {fmtEur(Number(plan.amount_eur))}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handlePayPlan(plan)}
                      className="flex-1 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-semibold"
                    >
                      Плати
                    </button>
                    <button
                      type="button"
                      onClick={() => setMatchingPlan(plan)}
                      className="flex-1 py-1.5 rounded-xl bg-violet-500/20 text-violet-200 text-xs font-semibold"
                    >
                      Свържи
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePlanStatus(plan)}
                      className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] text-zinc-300 text-xs"
                    >
                      Минало
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Месечна прогноза на компактни карти */}
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-white">Прогноза по месеци</h2>
          <div className="divide-y divide-white/[0.06]">
            {projection.map((row) => (
              <div key={row.ym} className="py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-white">{row.label}</span>
                    {row.isCurrent && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                        Остатък
                      </span>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <span
                      className={`text-sm font-bold ${row.closing < 0 ? 'text-rose-400' : 'text-white'}`}
                    >
                      {fmtEur(row.closing)}
                    </span>
                    <span
                      className={`ml-2 text-xs font-medium ${
                        row.net >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({row.net >= 0 ? '+' : ''}
                      {fmtEur(row.net)})
                    </span>
                  </div>
                </div>

                {(row.badges.length > 0 || row.finishingLoans.length > 0) && (
                  <div className="flex flex-wrap gap-1">
                    {row.finishingLoans.map((l) => (
                      <span
                        key={l}
                        className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300"
                      >
                        Прикл: {l}
                      </span>
                    ))}
                    {row.badges.map((b, i) => (
                      <span
                        key={i}
                        className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Компактен План vs Реалност */}
        <PlanVsReality
          householdId={householdId}
          currentYm={currentYm}
          monthLabel={currentMonthLabel}
          categories={categories}
          budgets={budgets}
          rules={rules}
          occurrences={occurrences}
          matchedPlanTxIds={matchedPlanTxIds}
          histTxs={histTxs}
          compactMobile
          onUpdated={(msg) => {
            notify(msg);
            setReloadKey((k) => k + 1);
          }}
        />

        <button
          type="button"
          onClick={() => setShowMobileFull((v) => !v)}
          className="w-full py-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-xs font-semibold text-zinc-300"
        >
          {showMobileFull ? 'Скрий пълния десктоп режим ▲' : 'Отвори пълен режим (AI, Правила, Цели) ▼'}
        </button>
      </div>

      {/* ======================================================== */}
      {/* ПЪЛЕН ДЕСКТОП ИЗГЛЕД (или на мобилно при showMobileFull) */}
      {/* ======================================================== */}
      <div className={`${showMobileFull ? 'block' : 'hidden md:block'} space-y-6`}>
        <AiCashflowCopilot context={copilotContext} onExecuteActions={handleExecuteCopilotActions} />

        {/* KPI ЛЕНТА */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
            <p className="text-xs text-zinc-400">Текуща наличност</p>
            <p className="mt-1.5 text-2xl font-bold text-white tabular-nums">{fmtEur(totalCurrentBalance)}</p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {closures[0]
                ? `Последно приключен: ${formatYearMonthBg(closures[0].year_month)}`
                : 'Няма приключен месец'}
            </p>
          </div>

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-400">Променливи / мес.</p>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-300">
                {variableOverride != null
                  ? 'Ръчна'
                  : variableStats.limitsBase > 0
                  ? 'От лимити'
                  : 'Авто (3м)'}
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-bold text-sky-400 tabular-nums">
              {fmtEur(effectiveVariableMonthly)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Базови този мес.: {fmtEur(variableStats.currentMonthSpent)}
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
            <p className="mt-1 text-[11px] text-zinc-400">{minPoint ? `През ${minPoint.label}` : ''}</p>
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
            <p className="mt-1 text-[11px] text-zinc-400">{endPoint ? `Край на ${endPoint.label}` : ''}</p>
          </div>
        </div>

        {/* ГРАФИКА И ТАБЛИЦА */}
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                Крива на свободните средства (вкл. График + Проекти + Сезонност)
              </h2>
              <p className="text-xs text-zinc-400">
                Мачнатите/платените събития автоматично се изключват от остатъка без двойно броене
              </p>
            </div>

            <form onSubmit={handleSaveVariableBudget} className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-zinc-400">Симулация променливи (€):</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder={String(variableStats.limitsBase || variableStats.autoAvg)}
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
                    notify('Върната е автоматичната база (от лимитите по категории).');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-zinc-400 hover:text-white"
                  title="Използвай лимитите от План vs. Реалност (вкл. сезонни корекции)"
                >
                  <RotateCcw className="w-3 h-3" /> От лимити
                </button>
              )}
            </form>
          </div>

          {loading ? (
            <div className="h-60 rounded-2xl bg-white/[0.03] animate-pulse" />
          ) : (
            <div className="h-60">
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

          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-zinc-400">
                  <th className="py-2.5 pr-3">Месец</th>
                  <th className="py-2.5 px-2 text-right">Начало</th>
                  <th className="py-2.5 px-2 text-right">Приходи</th>
                  <th className="py-2.5 px-2 text-right">График</th>
                  <th className="py-2.5 px-2 text-right">Проекти / Съб.</th>
                  <th className="py-2.5 px-2 text-right">Променливи</th>
                  <th className="py-2.5 px-2 text-right">Нето</th>
                  <th className="py-2.5 pl-2 text-right">Крайно салдо</th>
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
                      {row.badges.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {row.badges.map((b, idx) => (
                            <span
                              key={idx}
                              className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300"
                            >
                              {b}
                            </span>
                          ))}
                        </div>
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
                      {row.projectsAndPlans > 0 ? `-${fmtEur(row.projectsAndPlans)}` : '—'}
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

        {/* 5 ТАБА */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'plan', label: 'План vs. Реалност', icon: SlidersHorizontal },
                {
                  id: 'schedule',
                  label: `График и Кредити (${pendingMobileOccurrences.length})`,
                  icon: Repeat,
                },
                {
                  id: 'projects',
                  label: `Проекти и Събития (${projectCashflowEntries.length + plans.filter((p) => !p.status || p.status === 'planned').length})`,
                  icon: FolderKanban,
                },
                { id: 'goals', label: `Цели (${goals.length})`, icon: Target },
                { id: 'closures', label: `Приключени (${closures.length})`, icon: Archive },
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

          {activeTab === 'plan' && (
            <PlanVsReality
              householdId={householdId}
              currentYm={currentYm}
              monthLabel={currentMonthLabel}
              categories={categories}
              budgets={budgets}
              rules={rules}
              occurrences={occurrences}
              matchedPlanTxIds={matchedPlanTxIds}
              histTxs={histTxs}
              onUpdated={(msg) => {
                notify(msg);
                setReloadKey((k) => k + 1);
              }}
            />
          )}

          {activeTab === 'schedule' && (
            <div className="space-y-5">
              {/* Падежи за текущия месец + ВИДИМА КАТЕГОРИЯ */}
              <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    График на падежите за <span className="capitalize text-emerald-400">{currentMonthLabel}</span>
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Всеки падеж показва точната категория, в която ще се запише
                  </p>
                </div>

                {currentMonthOccurrences.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">
                    Няма генерирани падежи за този месец. Добави правило отдолу.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.05]">
                    {currentMonthOccurrences.map((occ) => {
                      const rule = ruleById.get(occ.recurring_rule_id);
                      if (!rule) return null;
                      const isPaid = occ.status === 'paid';
                      const isSkipped = occ.status === 'skipped';

                      return (
                        <div
                          key={occ.id}
                          className={`py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isPaid || isSkipped ? 'opacity-60' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="px-2.5 py-1 rounded-xl bg-white/[0.06] text-xs font-bold text-white tabular-nums shrink-0">
                              {occ.due_date.slice(8, 10)}.{occ.due_date.slice(5, 7)}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-white">{rule.name}</span>
                                {renderCatBadge(rule.category_id)}
                                {isPaid && (
                                  <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                                    <CheckCircle2 className="w-3 h-3" /> Отчетено
                                  </span>
                                )}
                                {isSkipped && (
                                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-700 text-zinc-300">
                                    Вече е минало
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-zinc-400 mt-0.5">
                                {rule.total_installments
                                  ? `Вноска ${rule.paid_installments}/${rule.total_installments}`
                                  : rule.end_date
                                  ? `Срок до ${rule.end_date}`
                                  : 'Безсрочно правило'}
                                {rule.account_id && accById.get(rule.account_id)
                                  ? ` • ${accById.get(rule.account_id)?.name}`
                                  : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                            <span
                              className={`text-sm font-bold tabular-nums mr-1 ${
                                rule.type === 'income' ? 'text-emerald-400' : 'text-white'
                              }`}
                            >
                              {rule.type === 'income' ? '+' : '-'}
                              {fmtEur(Number(occ.expected_amount))}
                            </span>

                            {occ.status === 'scheduled' && (
                              <button
                                type="button"
                                onClick={() => handlePayOccurrence(occ)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold"
                              >
                                <Play className="w-3 h-3" /> {rule.type === 'income' ? 'Запиши' : 'Плати'}
                              </button>
                            )}
                            {occ.status !== 'paid' && (
                              <button
                                type="button"
                                onClick={() => handleSkipOccurrence(occ)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200"
                              >
                                <SkipForward className="w-3 h-3" /> {isSkipped ? 'Върни' : 'Минало е'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Списък правила/вноски + КАТЕГОРИЯ на всяко */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-7 space-y-3">
                  {rules.map((r) => {
                    const hasCounter = r.total_installments != null && r.total_installments > 0;
                    const pct = hasCounter
                      ? Math.min(100, Math.round((r.paid_installments / r.total_installments!) * 100))
                      : 0;
                    const remaining = hasCounter ? Math.max(0, r.total_installments! - r.paid_installments) : null;

                    return (
                      <div
                        key={r.id}
                        className={`rounded-3xl border p-5 space-y-3 ${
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
                              <h3 className="font-semibold text-white">{r.name}</h3>
                              {renderCatBadge(r.category_id)}
                            </div>
                            <p className="text-xs text-zinc-400 mt-1">
                              Падеж: {r.day_of_month}-то число
                              {r.end_date ? ` • Срок до: ${r.end_date}` : ''}
                              {r.account_id && accById.get(r.account_id)
                                ? ` • ${accById.get(r.account_id)?.name}`
                                : ''}
                            </p>
                          </div>
                          <span
                            className={`text-lg font-bold tabular-nums shrink-0 ${
                              r.type === 'income' ? 'text-emerald-400' : 'text-white'
                            }`}
                          >
                            {r.type === 'income' ? '+' : '-'}
                            {fmtEur(Number(r.amount_eur))}
                          </span>
                        </div>

                        {hasCounter && (
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="text-zinc-300">
                                Вноска {r.paid_installments} / {r.total_installments}
                              </span>
                              <span className="text-zinc-400">
                                Остават {remaining} ({fmtEur(remaining! * Number(r.amount_eur))})
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditRuleModal(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-200 hover:text-white transition"
                            >
                              <Pencil className="w-3 h-3 text-emerald-400" />
                              Редактирай
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleRule(r)}
                              className="px-2.5 py-1 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-xs text-zinc-400 hover:text-white"
                            >
                              {r.is_active ? 'Пауза' : 'Активирай'}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(r.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form
                  onSubmit={handleAddRule}
                  className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
                >
                  <div className="flex items-center gap-2">
                    <Plus className="w-5 h-5 text-emerald-400" />
                    <h3 className="text-base font-semibold text-white">Ново правило / Кредит</h3>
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
                    placeholder="Име (напр. Ипотека, Заплата, Кредит)"
                    value={rName}
                    onChange={(e) => setRName(e.target.value)}
                    className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                  />

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Сума (€)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        placeholder="262.02"
                        value={rAmount}
                        onChange={(e) => setRAmount(e.target.value)}
                        className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Падеж (ден)</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={rDay}
                        onChange={(e) => {
                          setRDay(e.target.value);
                          const num = parseInt(e.target.value, 10);
                          if (today && !isNaN(num)) setRAlreadyPassed(num < today.getDate());
                        }}
                        className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Срок до</label>
                      <input
                        type="date"
                        value={rEndDate}
                        onChange={(e) => setREndDate(e.target.value)}
                        className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-2 py-2 text-[11px] text-white"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 rounded-2xl bg-amber-500/[0.08] border border-amber-500/20 p-3 text-xs text-amber-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rAlreadyPassed}
                      onChange={(e) => setRAlreadyPassed(e.target.checked)}
                      className="accent-amber-400 w-4 h-4 mt-0.5 shrink-0"
                    />
                    <span>
                      <strong>Вече е минало за {formatYearMonthBg(currentYm)}</strong> (започни прогнозата от следващия месец)
                    </span>
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={rCategoryId}
                      onChange={(e) => setRCategoryId(e.target.value)}
                      className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                    >
                      <option value="">Категория...</option>
                      {categories
                        .filter((c) => c.type === rType)
                        .map((c) => (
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
                        <span>Брояч на вноски (напр. 11/18)</span>
                        <input
                          type="checkbox"
                          checked={rHasInstallments}
                          onChange={(e) => setRHasInstallments(e.target.checked)}
                          className="accent-emerald-400 w-4 h-4"
                        />
                      </label>
                      {rHasInstallments && (
                        <div className="grid grid-cols-2 gap-3">
                          <input
                            type="number"
                            min={0}
                            placeholder="Платени"
                            value={rPaidInst}
                            onChange={(e) => setRPaidInst(e.target.value)}
                            className="rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-xs text-white"
                          />
                          <input
                            type="number"
                            min={1}
                            required={rHasInstallments}
                            placeholder="Общо вноски"
                            value={rTotalInst}
                            onChange={(e) => setRTotalInst(e.target.value)}
                            className="rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-xs text-white"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm transition"
                  >
                    Добави в графика
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* ТАБ 3: ПРОЕКТИ + СЪБИТИЯ (С ВИДИМА КАТЕГОРИЯ И МАЧВАНЕ!) */}
          {activeTab === 'projects' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-white flex items-center gap-2">
                      <FolderKanban className="w-4 h-4 text-violet-400" />
                      Проекти с падеж в Cash Flow
                    </h3>
                    <span className="text-xs text-zinc-500">{projects.length} активни</span>
                  </div>

                  {projects.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-3">
                      Създай проект от меню „Проекти“, за да го включиш тук с падеж.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.05]">
                      {projects.map((proj) => {
                        const spent = projectSpentMap[proj.id] ?? 0;
                        const budget = proj.budget_eur != null ? Number(proj.budget_eur) : 0;
                        const rem = Math.max(0, budget - spent);
                        const itemizedCount = projectItems.filter(
                          (it) => it.tag_id === proj.id && it.include_in_cashflow !== false && it.planned_month
                        ).length;

                        return (
                          <div
                            key={proj.id}
                            className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <label className="flex items-center gap-3 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(proj.include_in_cashflow)}
                                onChange={(e) =>
                                  handleToggleProjectInCf(proj, e.target.checked, proj.cashflow_month ?? pMonth)
                                }
                                className="accent-emerald-400 w-4 h-4 shrink-0"
                              />
                              <div>
                                <p className="text-sm font-semibold text-white">#{proj.name}</p>
                                <p className="text-[11px] text-zinc-400">
                                  {itemizedCount > 0
                                    ? `${itemizedCount} разписани пера по месеци`
                                    : `Остатък за прогноза: ${fmtEur(rem)} (от ${fmtEur(budget)})`}
                                </p>
                              </div>
                            </label>

                            {proj.include_in_cashflow && itemizedCount === 0 && (
                              <input
                                type="month"
                                value={proj.cashflow_month ?? pMonth}
                                onChange={(e) => handleToggleProjectInCf(proj, true, e.target.value)}
                                className="rounded-xl bg-[#12151f] border border-emerald-400/40 px-2.5 py-1.5 text-xs text-white self-end sm:self-auto"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* ЕДНОКРАТНИ ПЛАНИРАНИ СЪБИТИЯ (КАТЕГОРИЯ + ТАГ + ПЛАТИ / СВЪРЖИ / МИНАЛО) */}
                <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-white">
                      Еднократни планирани събития ({plans.length})
                    </h3>
                    <span className="text-[11px] text-zinc-400">Категория + отчитане без двойно броене</span>
                  </div>

                  {plans.length === 0 ? (
                    <p className="text-xs text-zinc-500">Няма добавени еднократни събития.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {plans.map((p) => {
                        const isPaid = p.status === 'paid';
                        const isSkipped = p.status === 'skipped';
                        const linkedTag = p.tag_id ? tagById.get(p.tag_id) : null;

                        return (
                          <div
                            key={p.id}
                            className={`rounded-2xl border px-4 py-3 space-y-2 transition ${
                              isPaid || isSkipped
                                ? 'bg-white/[0.015] border-white/[0.04] opacity-65'
                                : 'bg-white/[0.025] border-white/[0.07]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-violet-500/20 text-violet-300 shrink-0">
                                    {formatYearMonthBg(p.year_month)}
                                  </span>
                                  <span className="text-sm font-semibold text-white">{p.title}</span>
                                  {isPaid && (
                                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                                      <CheckCircle2 className="w-3 h-3" /> Отчетено
                                    </span>
                                  )}
                                  {isSkipped && (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-700 text-zinc-300">
                                      Минало
                                    </span>
                                  )}
                                </div>

                                {/* ВИДИМА КАТЕГОРИЯ И ТАГ НА СЪБИТИЕТО */}
                                <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                                  {renderCatBadge(p.category_id)}
                                  {linkedTag && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 text-[10px]">
                                      #{linkedTag.name}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <span
                                className={`text-sm font-bold tabular-nums shrink-0 ${
                                  p.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {p.type === 'income' ? '+' : '-'}
                                {fmtEur(Number(p.amount_eur))}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.05]">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {!isPaid && !isSkipped && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handlePayPlan(p)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-semibold"
                                    >
                                      <Play className="w-3 h-3" /> Плати
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setMatchingPlan(p)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 text-[11px] font-semibold"
                                      title="Свържи с вече въведена транзакция"
                                    >
                                      <Link2 className="w-3 h-3" /> Свържи
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleTogglePlanStatus(p)}
                                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 text-[11px]"
                                >
                                  {isPaid || isSkipped ? 'Върни в плана' : 'Минало е'}
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleDeletePlan(p.id)}
                                className="p-1 rounded-lg text-zinc-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleAddPlan}
                className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <CalendarRange className="w-5 h-5 text-violet-400" />
                  <h3 className="text-base font-semibold text-white">Добави еднократно събитие</h3>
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
                  placeholder="Описание (напр. Каско, Бонус, Зимни гуми)"
                  value={pTitle}
                  onChange={(e) => setPTitle(e.target.value)}
                  className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                />

                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="month"
                    required
                    value={pMonth}
                    onChange={(e) => setPMonth(e.target.value)}
                    className="rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="Сума (€)"
                    value={pAmount}
                    onChange={(e) => setPAmount(e.target.value)}
                    className="rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={pCategoryId}
                    onChange={(e) => setPCategoryId(e.target.value)}
                    className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                  >
                    <option value="">Категория...</option>
                    {categories
                      .filter((c) => c.type === pType)
                      .map((c) => (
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

          {activeTab === 'goals' && (
            <SavingsGoalsPanel
              householdId={householdId}
              goals={goals}
              onUpdated={(msg) => {
                notify(msg);
                setReloadKey((k) => k + 1);
              }}
            />
          )}

          {activeTab === 'closures' && (
            <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
              {closures.length === 0 ? (
                <p className="text-center text-sm text-zinc-400 py-8">
                  Все още нямаш приключени месеци. Използвай „Приключи“ горе.
                </p>
              ) : (
                closures.map((c) => {
                  const isOpen = expandedClosureId === c.id;
                  const snaps = closureAccounts.filter((ca) => ca.closure_id === c.id);

                  return (
                    <div
                      key={c.id}
                      className="rounded-2xl bg-white/[0.02] border border-white/[0.07] overflow-hidden"
                    >
                      <div
                        onClick={() => setExpandedClosureId(isOpen ? null : c.id)}
                        className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-white/[0.03] cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">{formatYearMonthBg(c.year_month)}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-zinc-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                          />
                        </div>

                        <div className="flex items-center gap-4 text-xs tabular-nums flex-wrap">
                          <span className="text-emerald-400">+{fmtEur(Number(c.total_income))}</span>
                          <span className="text-rose-400">-{fmtEur(Number(c.total_expense))}</span>
                          <span className="text-sky-400">Инв: {fmtEur(Number(c.total_investments))}</span>
                          <span className="font-bold text-white">Край: {fmtEur(Number(c.closing_balance))}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteClosure(c.id);
                            }}
                            className="p-1 rounded-lg text-zinc-500 hover:text-rose-400"
                            title="Отключи месеца"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isOpen && snaps.length > 0 && (
                        <div className="px-4 py-3 border-t border-white/[0.06] bg-black/25 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                          {snaps.map((s) => (
                            <div
                              key={s.id}
                              className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3 text-xs"
                            >
                              <p className="text-zinc-400">{accById.get(s.account_id)?.name ?? 'Сметка'}</p>
                              <p className="font-bold text-white tabular-nums mt-1">
                                {fmtEur(Number(s.closing_balance))}
                              </p>
                              {Math.abs(Number(s.reconciled_diff)) >= 0.01 && (
                                <p className="text-[10px] text-amber-300 mt-0.5">
                                  Корекция: {Number(s.reconciled_diff) > 0 ? '+' : ''}
                                  {fmtEur(Number(s.reconciled_diff))}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* МОДАЛ: СВЪРЖИ (MATCH) ПЛАНИРАНО СЪБИТИЕ С РЕАЛНА ТРАНЗАКЦИЯ */}
      {matchingPlan && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMatchingPlan(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#10131d] border border-white/[0.1] p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-violet-400" />
                  Свържи „{matchingPlan.title}“ ({fmtEur(Number(matchingPlan.amount_eur))})
                </h2>
                <p className="text-xs text-zinc-400">
                  Избери вече въведената реална транзакция (подредени по близост на сумата)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMatchingPlan(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {matchCandidates.length === 0 ? (
              <p className="text-xs text-zinc-400 py-6 text-center">
                Няма намерени несвързани транзакции в последните 3 месеца.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {matchCandidates.map((tx) => {
                  const dateStr = new Date(tx.occurred_at).toLocaleDateString('bg-BG', {
                    day: '2-digit',
                    month: 'short',
                  });
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => handleMatchPlanToTx(matchingPlan, tx.id)}
                      className="w-full text-left py-3 px-2 hover:bg-white/[0.05] rounded-xl flex items-center justify-between gap-3 transition"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {tx.note || catById.get(tx.category_id ?? '')?.name || 'Транзакция'}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-zinc-400">{dateStr}</span>
                          {renderCatBadge(tx.category_id)}
                        </div>
                      </div>
                      <span className="text-sm font-bold text-emerald-400 tabular-nums shrink-0">
                        {fmtEur(Math.abs(Number(tx.amount_eur)))}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* МОДАЛ: ПРИКЛЮЧИ МЕСЕЦА */}
      {showCloseModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowCloseModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmCloseMonth}
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#10131d] border border-white/[0.1] p-5 sm:p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-400" />
                  Приключи месеца
                </h2>
                <p className="text-xs text-zinc-400">
                  Записва снимки на всяка отделна сметка и обновява прогнозата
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

            <div className="space-y-2.5">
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
                    Запиши корекция ({totalReconcileDiff > 0 ? '+' : ''}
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
      {/* МОДАЛ: РЕДАКЦИЯ НА ПРАВИЛО / КРЕДИТ */}
      {editingRule && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingRule(null)}
        >
          <form
            onSubmit={handleSaveEditRule}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-[#10131d] border border-white/[0.1] p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Редакция на правило / кредит</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 bg-white/[0.04] p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => setErType('expense')}
                className={`py-2 rounded-xl text-xs font-semibold ${
                  erType === 'expense' ? 'bg-rose-500 text-white' : 'text-zinc-400'
                }`}
              >
                Разход / Кредит
              </button>
              <button
                type="button"
                onClick={() => setErType('income')}
                className={`py-2 rounded-xl text-xs font-semibold ${
                  erType === 'income' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                Редовен приход
              </button>
            </div>

            <div>
              <label className="text-[11px] text-zinc-400 block mb-1">Име</label>
              <input
                type="text"
                required
                value={erName}
                onChange={(e) => setErName(e.target.value)}
                className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Сума (€)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={erAmount}
                  onChange={(e) => setErAmount(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Падеж (ден)</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={erDay}
                  onChange={(e) => setErDay(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Срок до</label>
                <input
                  type="date"
                  value={erEndDate}
                  onChange={(e) => setErEndDate(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-2 py-2 text-[11px] text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Категория</label>
                <select
                  value={erCategoryId}
                  onChange={(e) => setErCategoryId(e.target.value)}
                  className="w-full rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                >
                  <option value="">Без категория</option>
                  {categories
                    .filter((c) => c.type === erType)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {catLabel(c)}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Сметка</label>
                <select
                  value={erAccountId}
                  onChange={(e) => setErAccountId(e.target.value)}
                  className="w-full rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white"
                >
                  <option value="">Без сметка</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {erType === 'expense' && (
              <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-3.5 space-y-3">
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>Брояч на вноски (напр. 13/20)</span>
                  <input
                    type="checkbox"
                    checked={erHasInstallments}
                    onChange={(e) => setErHasInstallments(e.target.checked)}
                    className="accent-emerald-400 w-4 h-4"
                  />
                </label>
                {erHasInstallments && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Платени</label>
                      <input
                        type="number"
                        min={0}
                        value={erPaidInst}
                        onChange={(e) => setErPaidInst(e.target.value)}
                        className="w-full rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Общо вноски</label>
                      <input
                        type="number"
                        min={1}
                        required={erHasInstallments}
                        value={erTotalInst}
                        onChange={(e) => setErTotalInst(e.target.value)}
                        className="w-full rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="flex-1 py-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 font-semibold text-xs transition"
              >
                Откажи
              </button>
              <button
                type="submit"
                disabled={savingRuleEdit}
                className="flex-1 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs disabled:opacity-50 transition"
              >
                {savingRuleEdit ? 'Записване...' : 'Запази промените'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
