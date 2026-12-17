'use client';

import { useMemo, useState } from 'react';
import { Target, Plus, Trash2, CheckCircle2, Calendar } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { SavingsGoal, fmtEur } from '@/lib/types';

interface Props {
  householdId: string;
  goals: SavingsGoal[];
  onUpdated: (msg: string) => void;
}

export default function SavingsGoalsPanel({ householdId, goals, onUpdated }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🎯');
  const [target, setTarget] = useState('');
  const [current, setCurrent] = useState('0');
  const [deadline, setDeadline] = useState('');
  const [color, setColor] = useState('#10b981');
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const tVal = parseFloat(target.replace(',', '.'));
    const cVal = parseFloat(current.replace(',', '.')) || 0;
    if (!name.trim() || !tVal || tVal <= 0 || !householdId) return;

    setSaving(true);
    const { error } = await supabase.from('savings_goals').insert({
      household_id: householdId,
      name: name.trim(),
      icon: icon || '🎯',
      color,
      target_eur: tVal,
      current_eur: cVal,
      deadline: deadline || null,
      is_completed: cVal >= tVal,
    });
    setSaving(false);

    if (error) return alert('Грешка: ' + error.message);
    setName('');
    setTarget('');
    setCurrent('0');
    setDeadline('');
    onUpdated('Целта за спестяване е добавена.');
  }

  async function adjustGoal(goal: SavingsGoal, delta: number) {
    const next = Math.max(0, Math.round((Number(goal.current_eur) + delta) * 100) / 100);
    await supabase
      .from('savings_goals')
      .update({ current_eur: next, is_completed: next >= Number(goal.target_eur) })
      .eq('id', goal.id);
    onUpdated(`${goal.name}: ${fmtEur(next)}`);
  }

  async function customDeposit(goal: SavingsGoal) {
    const raw = prompt(`Колко € да добавиш (или извадиш с минус) към "${goal.name}"?`, '200');
    if (raw === null) return;
    const val = parseFloat(raw.replace(',', '.'));
    if (isNaN(val) || val === 0) return;
    await adjustGoal(goal, val);
  }

  async function handleDelete(id: string) {
    if (!confirm('Да изтрия ли тази цел за спестяване?')) return;
    await supabase.from('savings_goals').delete().eq('id', id);
    onUpdated('Целта е изтрита.');
  }

  function monthsUntil(deadlineStr: string | null) {
    if (!deadlineStr) return null;
    const now = new Date();
    const d = new Date(deadlineStr);
    const diff = (d.getFullYear() - now.getFullYear()) * 12 + (d.getMonth() - now.getMonth());
    return Math.max(1, diff);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-7 space-y-3">
        {goals.length === 0 ? (
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-8 text-center space-y-2">
            <Target className="w-8 h-8 text-emerald-400 mx-auto" />
            <p className="text-sm font-medium text-white">Още нямаш цели за спестяване</p>
            <p className="text-xs text-zinc-400">
              Добави Авариен фонд, Самоучастие за имот или Нов автомобил и следи колко €/мес. ти трябват.
            </p>
          </div>
        ) : (
          goals.map((g) => {
            const cur = Number(g.current_eur);
            const tgt = Number(g.target_eur);
            const rem = Math.max(0, tgt - cur);
            const pct = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
            const monthsLeft = monthsUntil(g.deadline);
            const monthlyNeeded = monthsLeft && rem > 0 ? Math.ceil(rem / monthsLeft) : null;

            return (
              <div
                key={g.id}
                className="rounded-3xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className="w-10 h-10 rounded-2xl flex items-center justify-center text-lg"
                      style={{ backgroundColor: `${g.color}22` }}
                    >
                      {g.icon}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-white">{g.name}</h3>
                        {g.is_completed && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" /> Постигната
                          </span>
                        )}
                      </div>
                      {g.deadline && (
                        <p className="text-[11px] text-zinc-400 flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3 h-3" /> Срок: {g.deadline}
                          {monthlyNeeded ? ` • Нужни ~${fmtEur(monthlyNeeded)}/мес.` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(g.id)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-bold text-white tabular-nums">
                      {fmtEur(cur)} <span className="text-zinc-400 font-normal">от {fmtEur(tgt)}</span>
                    </span>
                    <span className="font-semibold text-emerald-400 tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, backgroundColor: g.color }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => adjustGoal(g, 100)}
                    className="px-3 py-1 rounded-xl bg-white/[0.05] hover:bg-emerald-500/20 text-xs font-semibold text-emerald-300 transition"
                  >
                    +100 €
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustGoal(g, 500)}
                    className="px-3 py-1 rounded-xl bg-white/[0.05] hover:bg-emerald-500/20 text-xs font-semibold text-emerald-300 transition"
                  >
                    +500 €
                  </button>
                  <button
                    type="button"
                    onClick={() => customDeposit(g)}
                    className="px-3 py-1 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-300 transition"
                  >
                    Друга сума...
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ФОРМА ЗА НОВА ЦЕЛ */}
      <form
        onSubmit={handleAdd}
        className="lg:col-span-5 rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Plus className="w-5 h-5 text-emerald-400" />
          <h3 className="text-base font-semibold text-white">Нова цел за спестяване</h3>
        </div>

        <div className="grid grid-cols-12 gap-2">
          <input
            type="text"
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
            className="col-span-2 text-center rounded-2xl bg-white/[0.04] border border-white/[0.08] py-2.5 text-lg"
          />
          <input
            type="text"
            required
            placeholder="Име (напр. Авариен фонд, Нов SUV)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="col-span-8 rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
          />
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="col-span-2 h-11 w-full rounded-2xl bg-transparent border border-white/[0.08] cursor-pointer p-1"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-zinc-400 block mb-1">Целева сума (€)</label>
            <input
              type="text"
              inputMode="decimal"
              required
              placeholder="10000"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-zinc-400 block mb-1">Вече спестени (€)</label>
            <input
              type="text"
              inputMode="decimal"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-sm text-white outline-none"
            />
          </div>
        </div>

        <div>
          <label className="text-xs text-zinc-400 block mb-1">Краен срок (по избор)</label>
          <input
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-xs text-zinc-200 outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm disabled:opacity-50 transition"
        >
          {saving ? 'Записване...' : 'Добави цел'}
        </button>
      </form>
    </div>
  );
}
