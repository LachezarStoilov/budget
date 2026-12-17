'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  FolderKanban,
  Plus,
  ArrowLeft,
  Trash2,
  Check,
  Sparkles,
  CheckCircle2,
  Calendar,
  Pencil,
  Layers,
  TrendingUp,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, Category, ProjectBudgetItem, Tag, fmtEur } from '@/lib/types';

const PROJECT_TYPES = [
  { id: 'trip', label: 'Почивка / Пътуване', icon: '✈️', color: '#3b82f6' },
  { id: 'property', label: 'Имот / Ремонт', icon: '🏠', color: '#8b5cf6' },
  { id: 'car', label: 'Автомобил', icon: '🚗', color: '#f97316' },
  { id: 'event', label: 'Празник / Повод', icon: '🎉', color: '#ec4899' },
  { id: 'purchase', label: 'Голяма покупка', icon: '🛍️', color: '#10b981' },
  { id: 'project', label: 'Друг проект', icon: '📁', color: '#06b6d4' },
];

const BG_MONTHS_SHORT = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

function formatMonth(ym: string | null | undefined) {
  if (!ym) return '—';
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return `${BG_MONTHS_SHORT[m - 1]} ${y}`;
}

interface ProjectTx {
  id: string;
  occurred_at: string;
  type: string;
  amount_eur: number;
  category_id: string | null;
  account_id: string;
  note: string | null;
}

export default function ProjectsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [defaultYm, setDefaultYm] = useState('');
  const [householdId, setHouseholdId] = useState('');
  const [tags, setTags] = useState<Tag[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [spentByTag, setSpentByTag] = useState<Record<string, { spent: number; count: number }>>({});
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Избран проект за детайли
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [projectItems, setProjectItems] = useState<ProjectBudgetItem[]>([]);
  const [projectTxs, setProjectTxs] = useState<ProjectTx[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Форма: Нов проект
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('trip');
  const [newBudget, setNewBudget] = useState('');
  const [newIncludeCf, setNewIncludeCf] = useState(true);
  const [newCfMonth, setNewCfMonth] = useState('');

  // Редакция на бюджет на избрания проект
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  // Форма: Ново планирано перо в проекта
  const [itemTitle, setItemTitle] = useState('');
  const [itemMonth, setItemMonth] = useState('');
  const [itemAmount, setItemAmount] = useState('');
  const [itemCatId, setItemCatId] = useState('');
  const [itemIncludeCf, setItemIncludeCf] = useState(true);

  useEffect(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const nextD = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextYm = `${nextD.getFullYear()}-${String(nextD.getMonth() + 1).padStart(2, '0')}`;
    setDefaultYm(nextYm);
    setNewCfMonth(nextYm);
    setItemMonth(ym);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const [hhRes, tagRes, catRes, accRes] = await Promise.all([
        supabase.from('households').select('id').limit(1).single(),
        supabase.from('tags').select('*').order('name'),
        supabase.from('categories').select('*').order('sort_order'),
        supabase.from('accounts').select('*'),
      ]);

      if (!active) return;
      if (hhRes.data) setHouseholdId(hhRes.data.id);
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (accRes.data) setAccounts(accRes.data as Account[]);

      const loadedTags = (tagRes.data ?? []) as Tag[];
      setTags(loadedTags);

      const allLinks: { tag_id: string; transaction_id: string }[] = [];
      let from = 0;
      while (true) {
        const { data } = await supabase
          .from('transaction_tags')
          .select('tag_id, transaction_id')
          .range(from, from + 999);
        if (!data || data.length === 0) break;
        allLinks.push(...(data as { tag_id: string; transaction_id: string }[]));
        if (data.length < 1000) break;
        from += 1000;
      }

      const uniqueTxIds = Array.from(new Set(allLinks.map((l) => l.transaction_id)));
      const txAmountMap = new Map<string, { type: string; amount_eur: number }>();

      for (let i = 0; i < uniqueTxIds.length; i += 200) {
        const chunk = uniqueTxIds.slice(i, i + 200);
        const { data } = await supabase
          .from('transactions')
          .select('id, type, amount_eur')
          .in('id', chunk);
        for (const row of data ?? []) {
          txAmountMap.set(row.id, { type: row.type, amount_eur: Number(row.amount_eur) });
        }
      }

      const totals: Record<string, { spent: number; count: number }> = {};
      for (const link of allLinks) {
        const tx = txAmountMap.get(link.transaction_id);
        if (!tx || tx.type !== 'expense') continue;
        const cur = totals[link.tag_id] ?? { spent: 0, count: 0 };
        cur.spent += tx.amount_eur;
        cur.count += 1;
        totals[link.tag_id] = cur;
      }

      if (!active) return;
      setSpentByTag(totals);
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [reloadKey, supabase]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;

    async function loadDetail() {
      setLoadingDetail(true);
      const [itemsRes, linksRes] = await Promise.all([
        supabase
          .from('project_budget_items')
          .select('*')
          .eq('tag_id', selectedId)
          .order('planned_month', { ascending: true }),
        supabase.from('transaction_tags').select('transaction_id').eq('tag_id', selectedId),
      ]);

      const txIds = (linksRes.data ?? []).map((r) => r.transaction_id);
      const txs: ProjectTx[] = [];
      for (let i = 0; i < txIds.length; i += 200) {
        const chunk = txIds.slice(i, i + 200);
        const { data } = await supabase
          .from('transactions')
          .select('id, occurred_at, type, amount_eur, category_id, account_id, note')
          .in('id', chunk);
        if (data) txs.push(...(data as ProjectTx[]));
      }
      txs.sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime());

      if (!active) return;
      setProjectItems((itemsRes.data ?? []) as ProjectBudgetItem[]);
      setProjectTxs(txs);
      setLoadingDetail(false);
    }

    loadDetail();
    return () => {
      active = false;
    };
  }, [selectedId, reloadKey, supabase]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const expenseCats = useMemo(() => categories.filter((c) => c.type === 'expense' && !c.is_archived), [categories]);

  const projects = useMemo(
    () =>
      tags
        .filter((t) => t.is_project)
        .sort((a, b) => (a.status === 'completed' ? 1 : 0) - (b.status === 'completed' ? 1 : 0)),
    [tags]
  );

  const plainTags = useMemo(
    () => tags.filter((t) => !t.is_project && t.tag_type !== 'system'),
    [tags]
  );

  const selectedProject = tags.find((t) => t.id === selectedId) ?? null;

  const projectAnalytics = useMemo(() => {
    let realSpent = 0;
    const byCat = new Map<string, { name: string; icon: string; color: string; value: number }>();

    for (const tx of projectTxs) {
      if (tx.type !== 'expense') continue;
      const amt = Number(tx.amount_eur);
      realSpent += amt;

      const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
      const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      const key = parent?.id ?? 'uncat';
      const cur = byCat.get(key) ?? {
        name: parent?.name ?? 'Без категория',
        icon: parent?.icon ?? '📁',
        color: parent?.color ?? '#64748b',
        value: 0,
      };
      cur.value += amt;
      byCat.set(key, cur);
    }

    const plannedSum = projectItems.reduce((s, i) => s + Number(i.amount_eur), 0);
    const activeCfItemsCount = projectItems.filter((i) => i.include_in_cashflow !== false && i.planned_month).length;
    const catList = Array.from(byCat.values())
      .filter((x) => x.value !== 0)
      .sort((a, b) => b.value - a.value);

    return { realSpent, plannedSum, activeCfItemsCount, catList };
  }, [projectTxs, projectItems, catById]);

  function typeMeta(typeId: string) {
    return PROJECT_TYPES.find((p) => p.id === typeId) ?? PROJECT_TYPES[PROJECT_TYPES.length - 1];
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim().replace(/^#/, '');
    if (!clean || !householdId) return;

    const meta = typeMeta(newType);
    const budgetVal = newBudget.trim() ? parseFloat(newBudget.replace(',', '.')) : null;

    const { data, error } = await supabase
      .from('tags')
      .upsert(
        {
          household_id: householdId,
          name: clean,
          tag_type: newType,
          color: meta.color,
          is_active: true,
          is_project: true,
          budget_eur: budgetVal && !isNaN(budgetVal) ? budgetVal : null,
          include_in_cashflow: newIncludeCf,
          cashflow_month: newIncludeCf ? newCfMonth || defaultYm : null,
          status: 'active',
        },
        { onConflict: 'household_id,name' }
      )
      .select()
      .single();

    if (error) return alert('Грешка: ' + error.message);

    setNewName('');
    setNewBudget('');
    setShowCreate(false);
    notify(`Проект #${clean} е създаден.`);
    setReloadKey((k) => k + 1);
    if (data) setSelectedId(data.id);
  }

  async function handlePromoteTag(tag: Tag) {
    const input = prompt(`Задай планиран бюджет в EUR за проект #${tag.name} (или остави празно):`, '1000');
    if (input === null) return;
    const val = input.trim() ? parseFloat(input.replace(',', '.')) : null;

    const { error } = await supabase
      .from('tags')
      .update({
        is_project: true,
        budget_eur: val && !isNaN(val) ? val : null,
        status: 'active',
      })
      .eq('id', tag.id);

    if (error) return alert('Грешка: ' + error.message);
    notify(`#${tag.name} вече е активен проект.`);
    setReloadKey((k) => k + 1);
    setSelectedId(tag.id);
  }

  async function handleUpdateBudget(newVal: number | null) {
    if (!selectedProject) return;
    const { error } = await supabase
      .from('tags')
      .update({ budget_eur: newVal })
      .eq('id', selectedProject.id);
    if (!error) {
      setEditingBudget(false);
      notify('Бюджетът на проекта е обновен.');
      setReloadKey((k) => k + 1);
    }
  }

  async function handleUpdateProjectCashflow(include: boolean, month: string | null) {
    if (!selectedProject) return;
    const targetMonth = include ? month || selectedProject.cashflow_month || defaultYm : selectedProject.cashflow_month;
    const { error } = await supabase
      .from('tags')
      .update({ include_in_cashflow: include, cashflow_month: targetMonth })
      .eq('id', selectedProject.id);

    if (!error) {
      notify(
        include
          ? `Включен в Cash Flow за ${formatMonth(targetMonth)}.`
          : 'Изваден от Cash Flow прогнозата.'
      );
      setReloadKey((k) => k + 1);
    }
  }

  async function handleToggleStatus() {
    if (!selectedProject) return;
    const nextStatus = selectedProject.status === 'completed' ? 'active' : 'completed';
    const updates: Record<string, unknown> = { status: nextStatus };
    if (nextStatus === 'completed') updates.include_in_cashflow = false;
    await supabase.from('tags').update(updates).eq('id', selectedProject.id);
    notify(nextStatus === 'completed' ? 'Проектът е маркиран като приключен.' : 'Проектът е отново активен.');
    setReloadKey((k) => k + 1);
  }

  async function handleAddBudgetItem(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProject || !householdId) return;
    const amt = parseFloat(itemAmount.replace(',', '.'));
    if (!itemTitle.trim() || !amt || amt <= 0) return;

    const { error } = await supabase.from('project_budget_items').insert({
      household_id: householdId,
      tag_id: selectedProject.id,
      title: itemTitle.trim(),
      planned_month: itemMonth || null,
      amount_eur: amt,
      category_id: itemCatId || null,
      include_in_cashflow: itemIncludeCf,
    });

    if (error) return alert('Грешка: ' + error.message);
    setItemTitle('');
    setItemAmount('');
    notify('Планираното перо е добавено.');
    setReloadKey((k) => k + 1);
  }

  async function handleToggleItemCf(item: ProjectBudgetItem) {
    await supabase
      .from('project_budget_items')
      .update({ include_in_cashflow: !(item.include_in_cashflow !== false) })
      .eq('id', item.id);
    setReloadKey((k) => k + 1);
  }

  async function handleDeleteBudgetItem(id: string) {
    await supabase.from('project_budget_items').delete().eq('id', id);
    setReloadKey((k) => k + 1);
  }

  // ==================== ДЕТАЙЛЕН ИЗГЛЕД НА ПРОЕКТ ====================
  if (selectedProject) {
    const meta = typeMeta(selectedProject.tag_type);
    const budget = selectedProject.budget_eur != null ? Number(selectedProject.budget_eur) : null;
    const remaining = budget != null ? budget - projectAnalytics.realSpent : null;
    const pct = budget && budget > 0 ? Math.min(100, Math.round((projectAnalytics.realSpent / budget) * 100)) : 0;
    const overBudget = budget != null && projectAnalytics.realSpent > budget;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setEditingBudget(false);
              }}
              className="p-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-zinc-400 hover:text-white transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xl">{meta.icon}</span>
                <h1 className="text-2xl font-bold text-white">#{selectedProject.name}</h1>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                    selectedProject.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-violet-500/20 text-violet-300'
                  }`}
                >
                  {selectedProject.status === 'completed' ? 'Приключен' : 'Активен'}
                </span>
                {toast && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-xs">
                    <Check className="w-3 h-3" /> {toast}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">{meta.label}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleStatus}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-semibold text-zinc-200 self-start sm:self-auto"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            {selectedProject.status === 'completed' ? 'Отвори отново' : 'Маркирай приключен'}
          </button>
        </div>

        {/* CASH FLOW ИНТЕГРАЦИЯ НА ПРОЕКТА (ЧАВКА + МЕСЕЦ-ПАДЕЖ) */}
        <div className="rounded-3xl bg-gradient-to-r from-emerald-500/[0.08] via-violet-500/[0.07] to-transparent border border-emerald-500/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(selectedProject.include_in_cashflow)}
              onChange={(e) =>
                handleUpdateProjectCashflow(e.target.checked, selectedProject.cashflow_month ?? defaultYm)
              }
              className="accent-emerald-400 w-4 h-4 mt-0.5 shrink-0"
            />
            <div>
              <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                Включи проекта в Cash Flow прогнозата
              </p>
              <p className="text-xs text-zinc-400 mt-0.5">
                {projectAnalytics.activeCfItemsCount > 0
                  ? `Активни са ${projectAnalytics.activeCfItemsCount} разписани пера отдолу — те влизат в точните си месеци без двойно броене.`
                  : remaining != null
                  ? `В избрания месец ще влезе оставащият бюджет (${fmtEur(Math.max(0, remaining))}).`
                  : 'Задай бюджет на проекта или разпиши пера по месеци отдолу.'}
              </p>
            </div>
          </label>

          {selectedProject.include_in_cashflow && projectAnalytics.activeCfItemsCount === 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-zinc-400">Месец падеж:</span>
              <input
                type="month"
                value={selectedProject.cashflow_month ?? defaultYm}
                onChange={(e) => handleUpdateProjectCashflow(true, e.target.value)}
                className="rounded-xl bg-[#12151f] border border-emerald-400/40 px-3 py-1.5 text-xs font-semibold text-white outline-none"
              />
            </div>
          )}
        </div>

        {/* KPI КАРТИ */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-400">Планиран бюджет</p>
              <button
                type="button"
                onClick={() => {
                  setBudgetDraft(budget != null ? String(budget) : '');
                  setEditingBudget((v) => !v);
                }}
                className="text-zinc-500 hover:text-emerald-400"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
            {editingBudget ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = budgetDraft.trim() ? parseFloat(budgetDraft.replace(',', '.')) : null;
                  handleUpdateBudget(v && !isNaN(v) ? v : null);
                }}
                className="mt-2 flex gap-1.5"
              >
                <input
                  type="text"
                  inputMode="decimal"
                  autoFocus
                  value={budgetDraft}
                  onChange={(e) => setBudgetDraft(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.08] px-2.5 py-1 text-sm font-bold text-white outline-none"
                />
                <button className="px-2.5 py-1 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-bold">
                  ОК
                </button>
              </form>
            ) : (
              <p className="mt-1.5 text-2xl font-bold text-white tabular-nums">
                {budget != null ? fmtEur(budget) : 'Не е зададен'}
              </p>
            )}
          </div>

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
            <p className="text-xs text-zinc-400">Реално похарчено</p>
            <p className="mt-1.5 text-2xl font-bold text-rose-400 tabular-nums">
              {fmtEur(projectAnalytics.realSpent)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">{projectTxs.length} плащания</p>
          </div>

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
            <p className="text-xs text-zinc-400">Оставащ бюджет</p>
            <p
              className={`mt-1.5 text-2xl font-bold tabular-nums ${
                remaining == null ? 'text-zinc-500' : remaining >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {remaining != null ? fmtEur(remaining) : '—'}
            </p>
            {budget != null && (
              <p className="mt-1 text-[11px] text-zinc-400">
                Използвани {Math.round((projectAnalytics.realSpent / (budget || 1)) * 100)}%
              </p>
            )}
          </div>

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5">
            <p className="text-xs text-zinc-400">Сбор планирани пера</p>
            <p className="mt-1.5 text-2xl font-bold text-violet-300 tabular-nums">
              {fmtEur(projectAnalytics.plannedSum)}
            </p>
            {projectAnalytics.plannedSum > 0 && projectAnalytics.plannedSum !== budget && (
              <button
                type="button"
                onClick={() => handleUpdateBudget(projectAnalytics.plannedSum)}
                className="mt-1 text-[11px] text-emerald-400 hover:underline"
              >
                Задай за бюджет на проекта →
              </button>
            )}
          </div>
        </div>

        {/* ПРОГРЕС БАР */}
        {budget != null && budget > 0 && (
          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-400">Изпълнение на бюджета</span>
              <span className={overBudget ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                {overBudget
                  ? `Надвишен с ${fmtEur(projectAnalytics.realSpent - budget)}`
                  : `${pct}% усвоени`}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  overBudget
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                    : 'bg-gradient-to-r from-violet-500 to-emerald-400'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {/* ПЛАНИРАНИ ПЕРА + РАЗБИВКА ПО КАТЕГОРИИ */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-white">Планиран бюджет по пера</h2>
                <p className="text-xs text-zinc-400">
                  Сложи чавка „CF“, за да влезе конкретното перо в Cash Flow за избрания месец
                </p>
              </div>
              <Calendar className="w-4 h-4 text-violet-400" />
            </div>

            {projectItems.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-zinc-400">
                      <th className="py-2">Разход</th>
                      <th className="py-2">Месец</th>
                      <th className="py-2 text-center">CF</th>
                      <th className="py-2 text-right">Сума</th>
                      <th className="py-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {projectItems.map((it) => {
                      const cat = it.category_id ? catById.get(it.category_id) : undefined;
                      const inCf = it.include_in_cashflow !== false;
                      return (
                        <tr key={it.id} className="hover:bg-white/[0.02]">
                          <td className="py-2.5">
                            <p className="font-medium text-zinc-100">{it.title}</p>
                            {cat && <p className="text-[11px] text-zinc-500">{cat.icon} {cat.name}</p>}
                          </td>
                          <td className="py-2.5 text-zinc-400">{formatMonth(it.planned_month)}</td>
                          <td className="py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={inCf}
                              onChange={() => handleToggleItemCf(it)}
                              className="accent-emerald-400 w-3.5 h-3.5 cursor-pointer"
                              title="Включи това перо в Cash Flow"
                            />
                          </td>
                          <td className="py-2.5 text-right font-semibold text-white tabular-nums">
                            {fmtEur(Number(it.amount_eur))}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteBudgetItem(it.id)}
                              className="p-1 rounded-lg text-zinc-600 hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-zinc-500 py-3">
                Още няма разписани пера (напр. Самолетни билети, Хотел, Кола под наем).
              </p>
            )}

            <form onSubmit={handleAddBudgetItem} className="pt-3 border-t border-white/[0.06] space-y-2.5">
              <div className="grid grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Перо (напр. Хотел)"
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  className="col-span-12 sm:col-span-4 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white outline-none"
                />
                <input
                  type="month"
                  value={itemMonth}
                  onChange={(e) => setItemMonth(e.target.value)}
                  className="col-span-6 sm:col-span-3 rounded-xl bg-white/[0.04] border border-white/[0.08] px-2.5 py-2 text-xs text-white outline-none"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="Сума €"
                  value={itemAmount}
                  onChange={(e) => setItemAmount(e.target.value)}
                  className="col-span-6 sm:col-span-2 rounded-xl bg-white/[0.04] border border-white/[0.08] px-2.5 py-2 text-xs text-white outline-none"
                />
                <select
                  value={itemCatId}
                  onChange={(e) => setItemCatId(e.target.value)}
                  className="col-span-9 sm:col-span-2 rounded-xl bg-[#12151f] border border-white/[0.08] px-2 py-2 text-xs text-zinc-300"
                >
                  <option value="">Кат.</option>
                  {expenseCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="col-span-3 sm:col-span-1 rounded-xl bg-violet-500 hover:bg-violet-400 text-white flex items-center justify-center py-2"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={itemIncludeCf}
                  onChange={(e) => setItemIncludeCf(e.target.checked)}
                  className="accent-emerald-400"
                />
                Включи новото перо в Cash Flow за избрания месец
              </label>
            </form>
          </div>

          <div className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Реално по категории</h2>
              <Layers className="w-4 h-4 text-emerald-400" />
            </div>

            {projectAnalytics.catList.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">Все още няма реални разходи.</p>
            ) : (
              <div className="space-y-3">
                {projectAnalytics.catList.map((c) => {
                  const share =
                    projectAnalytics.realSpent > 0
                      ? Math.round((c.value / projectAnalytics.realSpent) * 100)
                      : 0;
                  return (
                    <div key={c.name} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-200 font-medium">
                          {c.icon} {c.name}
                        </span>
                        <span className="text-white font-semibold tabular-nums">
                          {fmtEur(c.value)} <span className="text-zinc-400 font-normal">({share}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(share, 3)}%`, backgroundColor: c.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* ИСТОРИЯ НА ПЛАЩАНИЯТА */}
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
          <h2 className="text-base font-semibold text-white">
            История на плащанията ({projectTxs.length})
          </h2>

          {loadingDetail ? (
            <div className="h-24 rounded-2xl bg-white/[0.03] animate-pulse" />
          ) : projectTxs.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Добавяй таг <strong>#{selectedProject.name}</strong> към транзакциите, за да се събират тук автоматично.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {projectTxs.map((tx) => {
                const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
                const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
                const acc = accById.get(tx.account_id);
                const dateStr = new Date(tx.occurred_at).toLocaleDateString('bg-BG', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                });
                return (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-sm shrink-0"
                        style={{ backgroundColor: `${parent?.color ?? '#64748b'}22` }}
                      >
                        {parent?.icon ?? '💳'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-100 truncate">
                          {tx.note || cat?.name || 'Разход'}
                        </p>
                        <p className="text-xs text-zinc-400">
                          {dateStr} • {cat?.name ?? 'Без категория'} • {acc?.name}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-sm font-semibold tabular-nums shrink-0 ${
                        tx.amount_eur < 0 ? 'text-emerald-400' : 'text-white'
                      }`}
                    >
                      {tx.amount_eur < 0 ? '+' : '-'}
                      {fmtEur(Math.abs(Number(tx.amount_eur)))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== СПИСЪК С ВСИЧКИ ПРОЕКТИ ====================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-white">Проекти и Бюджети</h1>
            {toast && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">
                <Check className="w-3.5 h-3.5" /> {toast}
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-400">
            Категорията казва „За какво са парите“, а проектът – „Защо сме ги похарчили“
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 text-white font-semibold text-xs shadow-lg shadow-violet-500/20 self-start sm:self-auto transition"
        >
          <Plus className="w-4 h-4" />
          Нов проект
        </button>
      </div>

      {/* ФОРМА ЗА НОВ ПРОЕКТ (С ЧАВКА ЗА CASH FLOW + МЕСЕЦ) */}
      {showCreate && (
        <form
          onSubmit={handleCreateProject}
          className="rounded-3xl bg-white/[0.04] border border-violet-500/30 p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-white">Създай нов проект</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Име (напр. Австрия2027)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-2xl bg-white/[0.05] border border-white/[0.1] px-3.5 py-2.5 text-sm text-white outline-none"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value)}
              className="rounded-2xl bg-[#12151f] border border-white/[0.1] px-3 py-2.5 text-sm text-white"
            >
              {PROJECT_TYPES.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.icon} {pt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              inputMode="decimal"
              placeholder="Планиран бюджет (€)"
              value={newBudget}
              onChange={(e) => setNewBudget(e.target.value)}
              className="rounded-2xl bg-white/[0.05] border border-white/[0.1] px-3.5 py-2.5 text-sm text-white outline-none"
            />
            <button
              type="submit"
              className="rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm py-2.5 transition"
            >
              Създай проект
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-white/[0.07]">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={newIncludeCf}
                onChange={(e) => setNewIncludeCf(e.target.checked)}
                className="accent-emerald-400 w-4 h-4"
              />
              Добави в Cash Flow прогнозата за:
            </label>
            {newIncludeCf && (
              <input
                type="month"
                value={newCfMonth}
                onChange={(e) => setNewCfMonth(e.target.value)}
                className="rounded-xl bg-[#12151f] border border-emerald-400/40 px-3 py-1.5 text-xs text-white outline-none"
              />
            )}
          </div>
        </form>
      )}

      {/* МРЕЖА С ПРОЕКТИ */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          <div className="h-44 rounded-3xl bg-white/[0.04]" />
          <div className="h-44 rounded-3xl bg-white/[0.04]" />
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-8 text-center space-y-2">
          <FolderKanban className="w-8 h-8 text-violet-400 mx-auto" />
          <p className="text-sm font-medium text-white">Още нямаш активни проекти с бюджет</p>
          <p className="text-xs text-zinc-400">
            Създай нов проект от бутона горе или превърни някой от готовите си #тагове отдолу с 1 клик.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => {
            const meta = typeMeta(p.tag_type);
            const st = spentByTag[p.id] ?? { spent: 0, count: 0 };
            const budget = p.budget_eur != null ? Number(p.budget_eur) : null;
            const pct = budget && budget > 0 ? Math.min(100, Math.round((st.spent / budget) * 100)) : 0;
            const over = budget != null && st.spent > budget;

            return (
              <button
                type="button"
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`text-left rounded-3xl border p-5 space-y-4 hover:border-white/[0.18] transition ${
                  p.status === 'completed'
                    ? 'bg-white/[0.015] border-white/[0.05] opacity-75'
                    : 'bg-white/[0.03] border-white/[0.08]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-10 h-10 rounded-2xl flex items-center justify-center text-lg"
                      style={{ backgroundColor: `${meta.color}22` }}
                    >
                      {meta.icon}
                    </span>
                    <div>
                      <h3 className="font-bold text-white">#{p.name}</h3>
                      <p className="text-[11px] text-zinc-400">
                        {meta.label} • {st.count} плащания
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {p.status === 'completed' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                        Готов
                      </span>
                    )}
                    {p.include_in_cashflow && p.status !== 'completed' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                        CF: {formatMonth(p.cashflow_month)}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xl font-bold text-white tabular-nums">{fmtEur(st.spent)}</span>
                    {budget != null && (
                      <span className="text-xs text-zinc-400 tabular-nums">от {fmtEur(budget)}</span>
                    )}
                  </div>

                  {budget != null && budget > 0 && (
                    <>
                      <div className="mt-2 h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${over ? 'bg-rose-500' : 'bg-violet-400'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className={`mt-1.5 text-xs ${over ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {over
                          ? `Надвишен с ${fmtEur(st.spent - budget)}`
                          : `Остават ${fmtEur(budget - st.spent)}`}
                      </p>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {plainTags.length > 0 && (
        <div className="rounded-3xl bg-white/[0.02] border border-white/[0.06] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Превърни съществуващ #таг в проект с бюджет</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {plainTags.map((t) => {
              const st = spentByTag[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handlePromoteTag(t)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/[0.03] hover:bg-violet-500/15 border border-white/[0.08] hover:border-violet-400/40 text-xs text-zinc-200 transition"
                >
                  <span className="font-semibold text-violet-300">#{t.name}</span>
                  {st && <span className="text-zinc-400 tabular-nums">({fmtEur(st.spent)})</span>}
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
