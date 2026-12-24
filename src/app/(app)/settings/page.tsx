'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  GitMerge,
  Plus,
  Archive,
  RotateCcw,
  Tag as TagIcon,
  Check,
  Wallet,
  Trash2,
  Pencil,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, Category, Tag, fmtEur } from '@/lib/types';
import BalanceEditModal from '@/components/BalanceEditModal';
import ThemeToggle from '@/components/ThemeToggle';
import AutoTagSettingsCard from '@/components/AutoTagSettingsCard';

export default function SettingsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [householdId, setHouseholdId] = useState('');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [usageMap, setUsageMap] = useState<Record<string, number>>({});
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [editingAccount, setEditingAccount] = useState<Account | null>(null);

  // Редакция на категория
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatIcon, setEditCatIcon] = useState('📁');
  const [editCatColor, setEditCatColor] = useState('#10b981');
  const [editCatParentId, setEditCatParentId] = useState('');
  const [savingCatEdit, setSavingCatEdit] = useState(false);

  // Нова категория
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('📁');
  const [newType, setNewType] = useState<'expense' | 'income'>('expense');
  const [newParentId, setNewParentId] = useState('');
  const [newColor, setNewColor] = useState('#10b981');

  // Сливане (Merge)
  const [sourceCatId, setSourceCatId] = useState('');
  const [targetCatId, setTargetCatId] = useState('');
  const [merging, setMerging] = useState(false);

  // Нов таг и нова сметка
  const [newTagName, setNewTagName] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState<'card' | 'cash' | 'voucher'>('card');

  async function reload() {
    setLoading(true);
    setErrorMsg(null);
    const [hhRes, accRes, catRes, usageRes, tagRes] = await Promise.all([
      supabase.from('households').select('id').limit(1).single(),
      supabase.from('account_balances').select('*').order('name'),
      supabase.from('categories').select('*').order('type').order('sort_order'),
      supabase.from('category_usage_counts').select('category_id, tx_count'),
      supabase.from('tags').select('*').order('name'),
    ]);

    if (hhRes.error) setErrorMsg('Грешка при зареждане: ' + hhRes.error.message);
    if (hhRes.data) setHouseholdId(hhRes.data.id);
    if (accRes.data) setAccounts(accRes.data as Account[]);
    if (catRes.data) setCategories(catRes.data as Category[]);
    if (usageRes.data) {
      const m: Record<string, number> = {};
      for (const row of usageRes.data as { category_id: string; tx_count: number }[]) {
        m[row.category_id] = row.tx_count;
      }
      setUsageMap(m);
    }
    if (tagRes.data) setTags(tagRes.data as Tag[]);
    setLoading(false);
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  const activeCategories = categories.filter((c) => !c.is_archived);
  const archivedCategories = categories.filter((c) => c.is_archived);
  const parentOptions = activeCategories.filter((c) => !c.parent_id && c.type === newType);

  function hasChildren(catId: string) {
    return categories.some((c) => c.parent_id === catId);
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !householdId) return;
    const parent = categories.find((c) => c.id === newParentId);

    const { error } = await supabase.from('categories').insert({
      household_id: householdId,
      name: newName.trim(),
      icon: parent ? parent.icon : newIcon || '📁',
      color: parent ? parent.color : newColor,
      type: newType,
      parent_id: newParentId || null,
      sort_order: activeCategories.length + 1,
    });

    if (error) return setErrorMsg('Грешка: ' + error.message);
    setNewName('');
    setNewParentId('');
    notify('Категорията е създадена.');
    reload();
  }

  async function handleMerge(e: React.FormEvent) {
    e.preventDefault();
    if (!sourceCatId || !targetCatId || sourceCatId === targetCatId) {
      return setErrorMsg('Избери две различни категории.');
    }
    const src = categories.find((c) => c.id === sourceCatId);
    const tgt = categories.find((c) => c.id === targetCatId);
    if (
      !confirm(
        `Всички транзакции от "${src?.name}" ще бъдат прехвърлени в "${tgt?.name}", а "${src?.name}" ще бъде архивирана. Продължаваме ли?`
      )
    ) {
      return;
    }

    setMerging(true);
    const { error } = await supabase.rpc('merge_categories', {
      p_source_id: sourceCatId,
      p_target_id: targetCatId,
    });
    setMerging(false);

    if (error) return setErrorMsg('Грешка при сливане: ' + error.message);
    setSourceCatId('');
    setTargetCatId('');
    notify(`"${src?.name}" е слята успешно в "${tgt?.name}".`);
    reload();
  }

  async function toggleArchive(cat: Category) {
    await supabase.from('categories').update({ is_archived: !cat.is_archived }).eq('id', cat.id);
    notify(cat.is_archived ? 'Категорията е възстановена.' : 'Категорията е архивирана.');
    reload();
  }

  async function handleHardDeleteCategory(cat: Category) {
    if (!confirm(`Да изтрия ли ОКОНЧАТЕЛНО празната категория "${cat.name}"?`)) return;
    const { error } = await supabase.rpc('delete_empty_category', { p_category_id: cat.id });
    if (error) return setErrorMsg(error.message);
    notify(`Категория "${cat.name}" е изтрита окончателно.`);
    reload();
  }

  function openEditCategory(cat: Category) {
    setEditingCat(cat);
    setEditCatName(cat.name);
    setEditCatIcon(cat.icon || '📁');
    setEditCatColor(cat.color || '#10b981');
    setEditCatParentId(cat.parent_id ?? '');
  }

  async function handleSaveEditCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCat || !editCatName.trim()) return;
    setSavingCatEdit(true);
    const parent = editCatParentId ? categories.find((p) => p.id === editCatParentId) : null;
    const { error } = await supabase
      .from('categories')
      .update({
        name: editCatName.trim(),
        icon: editCatIcon.trim() || (parent ? parent.icon : '📁'),
        color: editCatColor || (parent ? parent.color : '#10b981'),
        parent_id: editCatParentId || null,
      })
      .eq('id', editingCat.id);
    setSavingCatEdit(false);

    if (error) return setErrorMsg('Грешка при редакция: ' + error.message);
    setEditingCat(null);
    notify('Категорията е обновена.');
    reload();
  }

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    const clean = newTagName.trim().replace(/^#/, '');
    if (!clean || !householdId) return;
    const { error } = await supabase
      .from('tags')
      .insert({ household_id: householdId, name: clean, tag_type: 'project', color: '#8b5cf6' });
    if (error) return setErrorMsg('Грешка: ' + error.message);
    setNewTagName('');
    notify(`Таг #${clean} е добавен.`);
    reload();
  }

  async function toggleTag(t: Tag) {
    await supabase.from('tags').update({ is_active: !t.is_active }).eq('id', t.id);
    reload();
  }

  async function handleDeleteTag(t: Tag) {
    if (!confirm(`Да изтрия ли окончателно #${t.name}? Транзакциите ще останат, маха се само етикетът.`)) {
      return;
    }
    const { error } = await supabase.from('tags').delete().eq('id', t.id);
    if (error) return setErrorMsg('Грешка: ' + error.message);
    notify(`Таг #${t.name} е изтрит.`);
    reload();
  }

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!newAccName.trim() || !householdId) return;
    const { error } = await supabase.from('accounts').insert({
      household_id: householdId,
      name: newAccName.trim(),
      account_type: newAccType,
      sort_order: accounts.length + 1,
    });
    if (error) return setErrorMsg('Грешка: ' + error.message);
    setNewAccName('');
    notify('Сметката е добавена.');
    reload();
  }

  function catLabel(c: Category) {
    const parent = c.parent_id ? categories.find((p) => p.id === c.parent_id) : null;
    return parent ? `${parent.icon} ${parent.name} → ${c.name}` : `${c.icon} ${c.name}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Настройки</h1>
          <p className="text-sm text-zinc-400">Категории, сливане, корекция на салда и #тагове</p>
        </div>
        {toast && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            <Check className="w-3.5 h-3.5" /> {toast}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-sm text-rose-300">
          {errorMsg}
        </div>
      )}

      <ThemeToggle />

      {!loading && (
        <AutoTagSettingsCard
          tags={tags}
          onUpdated={(msg) => {
            notify(msg);
            reload();
          }}
        />
      )}

      {loading ? (
        <div className="h-40 rounded-3xl bg-white/[0.03] animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* СЛИВАНЕ НА КАТЕГОРИИ */}
            <form
              onSubmit={handleMerge}
              className="lg:col-span-6 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <GitMerge className="w-5 h-5 text-amber-400" />
                <div>
                  <h2 className="text-base font-semibold text-white">Обедини (Merge) категории</h2>
                  <p className="text-xs text-zinc-400">
                    Прехвърля всички стари транзакции от една категория в друга
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">От категория (ще се архивира)</label>
                  <select
                    value={sourceCatId}
                    onChange={(e) => setSourceCatId(e.target.value)}
                    className="w-full rounded-2xl bg-[#12151f] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                  >
                    <option value="">Избери категория...</option>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {catLabel(c)} ({usageMap[c.id] ?? 0} бр.)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Към целева категория</label>
                  <select
                    value={targetCatId}
                    onChange={(e) => setTargetCatId(e.target.value)}
                    className="w-full rounded-2xl bg-[#12151f] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                  >
                    <option value="">Избери целева категория...</option>
                    {activeCategories
                      .filter((c) => {
                        const src = categories.find((x) => x.id === sourceCatId);
                        return c.id !== sourceCatId && (!src || c.type === src.type);
                      })
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {catLabel(c)} ({usageMap[c.id] ?? 0} бр.)
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={merging || !sourceCatId || !targetCatId}
                className="w-full py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm disabled:opacity-40 transition"
              >
                {merging ? 'Сливане...' : 'Обедини категориите'}
              </button>
            </form>

            {/* НОВА КАТЕГОРИЯ */}
            <form
              onSubmit={handleCreateCategory}
              className="lg:col-span-6 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-white">Нова категория / подкатегория</h2>
                  <p className="text-xs text-zinc-400">Остави „Главна категория“ за ново основно перо</p>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={newIcon}
                  onChange={(e) => setNewIcon(e.target.value)}
                  className="col-span-2 text-center rounded-2xl bg-white/[0.04] border border-white/[0.08] py-2.5 text-lg"
                  title="Икона"
                />
                <input
                  type="text"
                  required
                  placeholder="Име (напр. Спорт, Ремонт)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="col-span-8 rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                />
                <input
                  type="color"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="col-span-2 h-11 w-full rounded-2xl bg-transparent border border-white/[0.08] cursor-pointer p-1"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={newType}
                  onChange={(e) => {
                    setNewType(e.target.value as 'expense' | 'income');
                    setNewParentId('');
                  }}
                  className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white"
                >
                  <option value="expense">Разход</option>
                  <option value="income">Приход</option>
                </select>

                <select
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className="rounded-2xl bg-[#12151f] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white"
                >
                  <option value="">Главна категория</option>
                  {parentOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      Под: {p.icon} {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-sm transition"
              >
                Добави категория
              </button>
            </form>
          </div>

          {/* СМЕТКИ (С КОРЕКЦИЯ НА САЛДА) И ТАГОВЕ */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-sky-400" />
                <div>
                  <h2 className="text-base font-semibold text-white">Сметки и салда ({accounts.length})</h2>
                  <p className="text-xs text-zinc-400">Кликни моливчето за корекция или зануляване</p>
                </div>
              </div>

              <div className="space-y-2">
                {accounts.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/[0.02] border border-white/[0.06] text-sm"
                  >
                    <span className="text-zinc-200">{a.name}</span>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-white tabular-nums">
                        {fmtEur(Number(a.current_balance ?? 0))}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingAccount(a)}
                        title="Коригирай или занули салдо"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddAccount} className="flex gap-2 pt-2">
                <input
                  type="text"
                  placeholder="Нова сметка (напр. Revolut)"
                  value={newAccName}
                  onChange={(e) => setNewAccName(e.target.value)}
                  className="flex-1 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white outline-none"
                />
                <select
                  value={newAccType}
                  onChange={(e) => setNewAccType(e.target.value as 'card' | 'cash' | 'voucher')}
                  className="rounded-xl bg-[#12151f] border border-white/[0.08] px-2.5 py-2 text-xs text-white"
                >
                  <option value="card">Карта</option>
                  <option value="cash">Кеш</option>
                  <option value="voucher">Ваучери</option>
                </select>
                <button className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-semibold">
                  Добави
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <TagIcon className="w-5 h-5 text-violet-400" />
                <div>
                  <h2 className="text-base font-semibold text-white">Проекти и флагове (#тагове)</h2>
                  <p className="text-xs text-zinc-400">Кликни името за скриване • Кошче за изтриване</p>
                </div>
              </div>

              <form onSubmit={handleAddTag} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Нов таг (напр. Майорка2027)"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  className="flex-1 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white outline-none"
                />
                <button className="px-3.5 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold">
                  Добави
                </button>
              </form>

              <div className="flex flex-wrap gap-2">
                {tags.map((t) => (
                  <div
                    key={t.id}
                    className={`inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full text-xs border transition ${
                      t.is_active
                        ? 'bg-violet-500/15 border-violet-400/40 text-violet-200'
                        : 'bg-white/[0.02] border-white/[0.06] text-zinc-500'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTag(t)}
                      className={t.is_active ? '' : 'line-through'}
                    >
                      #{t.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTag(t)}
                      title="Изтрий окончателно"
                      className="p-1 rounded-full text-zinc-500 hover:text-rose-400 hover:bg-rose-500/15 transition"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* АКТИВНИ И АРХИВИРАНИ КАТЕГОРИИ (С HARD DELETE ЗА ПРАЗНИТЕ) */}
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Активни категории ({activeCategories.length})</h2>
              <p className="text-xs text-zinc-400">
                Категориите с 0 транзакции могат да бъдат изтрити окончателно (червено кошче)
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {activeCategories.map((c) => {
                const cnt = usageMap[c.id] ?? 0;
                const canHardDelete = cnt === 0 && !hasChildren(c.id);

                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-zinc-200 truncate">{catLabel(c)}</p>
                      <p className="text-[11px] text-zinc-500">{cnt} транзакции</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditCategory(c)}
                        title="Редактирай име, икона или цвят"
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-emerald-400 hover:bg-emerald-500/10 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {canHardDelete ? (
                        <button
                          type="button"
                          onClick={() => handleHardDeleteCategory(c)}
                          title="Изтрий окончателно (празна категория)"
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleArchive(c)}
                          title="Архивирай"
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-amber-400 hover:bg-amber-500/10"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {archivedCategories.length > 0 && (
              <div className="pt-4 border-t border-white/[0.06] space-y-2">
                <p className="text-xs text-zinc-400">
                  Архивирани ({archivedCategories.length}) — празните могат да се изтрият окончателно
                </p>
                <div className="flex flex-wrap gap-2">
                  {archivedCategories.map((c) => {
                    const cnt = usageMap[c.id] ?? 0;
                    const canHardDelete = cnt === 0 && !hasChildren(c.id);
                    return (
                      <div
                        key={c.id}
                        className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-xl bg-white/[0.02] border border-white/[0.06] text-xs text-zinc-400"
                      >
                        <button
                          type="button"
                          onClick={() => toggleArchive(c)}
                          className="inline-flex items-center gap-1.5 hover:text-emerald-400"
                          title="Възстанови категорията"
                        >
                          <RotateCcw className="w-3 h-3" /> {catLabel(c)} ({cnt})
                        </button>
                        {canHardDelete && (
                          <button
                            type="button"
                            onClick={() => handleHardDeleteCategory(c)}
                            title="Изтрий окончателно"
                            className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/15"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {editingAccount && (
        <BalanceEditModal
          account={editingAccount}
          onClose={() => setEditingAccount(null)}
          onSaved={(msg) => {
            setEditingAccount(null);
            notify(msg);
            reload();
          }}
        />
      )}

      {/* МОДАЛ ЗА РЕДАКЦИЯ НА КАТЕГОРИЯ */}
      {editingCat && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingCat(null)}
        >
          <form
            onSubmit={handleSaveEditCategory}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#10131d] border border-white/[0.1] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Редакция на категория</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingCat(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={editCatIcon}
                onChange={(e) => setEditCatIcon(e.target.value)}
                title="Икона (емоджи)"
                className="w-14 text-center rounded-2xl bg-white/[0.04] border border-white/[0.08] py-2.5 text-lg"
              />
              <input
                type="text"
                required
                value={editCatName}
                onChange={(e) => setEditCatName(e.target.value)}
                placeholder="Име на категорията"
                className="flex-1 rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
              />
              <input
                type="color"
                value={editCatColor}
                onChange={(e) => setEditCatColor(e.target.value)}
                title="Цвят"
                className="w-12 h-11 rounded-2xl bg-transparent border border-white/[0.08] cursor-pointer p-1"
              />
            </div>

            {!hasChildren(editingCat.id) && (
              <div>
                <label className="text-xs text-zinc-400 block mb-1">Главна категория (родител)</label>
                <select
                  value={editCatParentId}
                  onChange={(e) => setEditCatParentId(e.target.value)}
                  className="w-full rounded-2xl bg-[#12151f] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
                >
                  <option value="">Главна категория (без родител)</option>
                  {activeCategories
                    .filter((p) => !p.parent_id && p.type === editingCat.type && p.id !== editingCat.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.icon} {p.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCat(null)}
                className="flex-1 py-2.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 font-semibold text-xs transition"
              >
                Откажи
              </button>
              <button
                type="submit"
                disabled={savingCatEdit}
                className="flex-1 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs disabled:opacity-50 transition"
              >
                {savingCatEdit ? 'Записване...' : 'Запази'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
