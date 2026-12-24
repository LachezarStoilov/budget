'use client';

import { useMemo, useState } from 'react';
import { CalendarRange, Check, Plane, Power, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Tag } from '@/lib/types';

interface AutoTagSettingsCardProps {
  tags: Tag[];
  onUpdated: (msg: string) => void;
}

export default function AutoTagSettingsCard({ tags, onUpdated }: AutoTagSettingsCardProps) {
  const supabase = useMemo(() => createClient(), []);
  const activeTags = useMemo(
    () => tags.filter((t) => t.is_active && t.status !== 'completed'),
    [tags]
  );

  const manualActiveTag = useMemo(
    () => activeTags.find((t) => t.auto_tag_active) ?? null,
    [activeTags]
  );

  const dateRuleTags = useMemo(
    () => activeTags.filter((t) => t.auto_tag_by_dates && t.start_date && t.end_date),
    [activeTags]
  );

  const [selectedTagId, setSelectedTagId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [busy, setBusy] = useState(false);

  function handleSelectTagForDates(id: string) {
    setSelectedTagId(id);
    const t = activeTags.find((x) => x.id === id);
    setStartDate(t?.start_date ?? '');
    setEndDate(t?.end_date ?? '');
  }

  async function toggleManualMode(tag: Tag) {
    setBusy(true);
    const turningOn = !tag.auto_tag_active;

    // Изключваме другите ръчно активни, за да има един ясен активен проект
    if (turningOn) {
      const otherActiveIds = activeTags
        .filter((t) => t.auto_tag_active && t.id !== tag.id)
        .map((t) => t.id);
      if (otherActiveIds.length > 0) {
        await supabase.from('tags').update({ auto_tag_active: false }).in('id', otherActiveIds);
      }
    }

    const { error } = await supabase
      .from('tags')
      .update({ auto_tag_active: turningOn })
      .eq('id', tag.id);

    setBusy(false);
    if (!error) {
      window.dispatchEvent(new Event('budgetflow:autotag-updated'));
      onUpdated(
        turningOn
          ? `Режим „Активен проект“ е включен за #${tag.name}.`
          : `Авто-тагването за #${tag.name} е спряно.`
      );
    }
  }

  async function handleSaveDateRule(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTagId || !startDate || !endDate) return;
    if (endDate < startDate) {
      alert('Крайната дата трябва да е след началната.');
      return;
    }

    setBusy(true);
    const { error } = await supabase
      .from('tags')
      .update({
        start_date: startDate,
        end_date: endDate,
        auto_tag_by_dates: true,
      })
      .eq('id', selectedTagId);
    setBusy(false);

    if (!error) {
      const tag = activeTags.find((t) => t.id === selectedTagId);
      window.dispatchEvent(new Event('budgetflow:autotag-updated'));
      setSelectedTagId('');
      setStartDate('');
      setEndDate('');
      onUpdated(`Авто-тагване по дати е зададено за #${tag?.name ?? ''}.`);
    }
  }

  async function disableDateRule(tag: Tag) {
    setBusy(true);
    const { error } = await supabase
      .from('tags')
      .update({ auto_tag_by_dates: false })
      .eq('id', tag.id);
    setBusy(false);

    if (!error) {
      window.dispatchEvent(new Event('budgetflow:autotag-updated'));
      onUpdated(`Авто-тагването по дати за #${tag.name} е изключено.`);
    }
  }

  if (activeTags.length === 0) return null;

  return (
    <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5 sm:p-6 space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <Plane className="w-5 h-5 text-sky-400 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-white">Режим пътуване / Авто-тагване към проект</h2>
            <p className="text-xs text-zinc-400">
              Автоматично добавя #таг към новите разходи (в „Нова транзакция“ и „Входящи“) — синхронизирано за двамата
            </p>
          </div>
        </div>
        {manualActiveTag && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-semibold">
            <Check className="w-3.5 h-3.5" /> Активен: #{manualActiveTag.name}
          </span>
        )}
      </div>

      {/* 1. БЪРЗ РЪЧЕН РЕЖИМ ("В МОМЕНТА СЪМ В ПРОЕКТА") */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Power className="w-3.5 h-3.5 text-emerald-400" />
          <span>В момента съм в проекта (1-клик включване/спиране):</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeTags.map((t) => {
            const isOn = Boolean(t.auto_tag_active);
            return (
              <button
                key={t.id}
                type="button"
                disabled={busy}
                onClick={() => toggleManualMode(t)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition disabled:opacity-50 ${
                  isOn
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 font-semibold'
                    : 'bg-white/[0.03] border-white/[0.08] text-zinc-300 hover:bg-white/[0.07]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${isOn ? 'bg-emerald-400' : 'bg-zinc-600'}`}
                />
                #{t.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. АВТОМАТИЧНО ПО ДАТИ (ОТ ДАТА -> ДО ДАТА) */}
      <div className="pt-4 border-t border-white/[0.06] space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <CalendarRange className="w-3.5 h-3.5 text-sky-400" />
          <span>Автоматично по дати (всеки разход в периода влиза в проекта):</span>
        </div>

        <form onSubmit={handleSaveDateRule} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <select
            value={selectedTagId}
            onChange={(e) => handleSelectTagForDates(e.target.value)}
            required
            className="sm:col-span-4 rounded-2xl bg-[#12151f] border border-white/[0.08] px-3 py-2.5 text-xs text-white outline-none"
          >
            <option value="">Избери проект / #таг...</option>
            {activeTags.map((t) => (
              <option key={t.id} value={t.id}>
                #{t.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            required
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="От дата"
            className="sm:col-span-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white outline-none"
          />

          <input
            type="date"
            required
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="До дата"
            className="sm:col-span-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white outline-none"
          />

          <button
            type="submit"
            disabled={busy || !selectedTagId || !startDate || !endDate}
            className="sm:col-span-2 py-2.5 px-3 rounded-2xl bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold text-xs disabled:opacity-40 transition"
          >
            Запази
          </button>
        </form>

        {dateRuleTags.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {dateRuleTags.map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-2 pl-3 pr-1.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-xs text-sky-200"
              >
                <span className="font-semibold">#{t.name}</span>
                <span className="text-[11px] opacity-80 tabular-nums">
                  {t.start_date} → {t.end_date}
                </span>
                <button
                  type="button"
                  onClick={() => disableDateRule(t)}
                  title="Изключи авто-тагването по дати"
                  className="p-1 rounded-full hover:bg-rose-500/20 hover:text-rose-300 transition"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
