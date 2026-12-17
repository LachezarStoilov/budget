'use client';

import { useState } from 'react';
import { X, Wallet, Eraser, History } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, fmtEur } from '@/lib/types';

interface Props {
  account: Account;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function BalanceEditModal({ account, onClose, onSaved }: Props) {
  const supabase = createClient();
  const currentVal = Number(account.current_balance ?? 0);

  const [target, setTarget] = useState(currentVal.toFixed(2));
  const [mode, setMode] = useState<'static' | 'adjustment'>('static');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedTarget = parseFloat(target.replace(',', '.'));
  const diff = isNaN(parsedTarget) ? 0 : Math.round((parsedTarget - currentVal) * 100) / 100;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isNaN(parsedTarget)) {
      setError('Въведи валидна сума.');
      return;
    }
    if (Math.abs(diff) < 0.01) {
      onClose();
      return;
    }

    setSaving(true);
    setError(null);

    const { error: rpcError } = await supabase.rpc('adjust_account_balance', {
      p_account_id: account.id,
      p_target_balance: parsedTarget,
      p_mode: mode,
      p_note: note.trim() || null,
    });

    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    onSaved(
      mode === 'static'
        ? `${account.name} е обновена статично до ${fmtEur(parsedTarget)}.`
        : `Записан е Modified Balance (${diff > 0 ? '+' : ''}${fmtEur(diff)}) за ${account.name}.`
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#10131d] border border-white/[0.1] p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2.5">
            <Wallet className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">Корекция на салдо</h2>
              <p className="text-xs text-zinc-400">
                {account.name} • Текущо: {fmtEur(currentVal)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Ново салдо + бърз бутон Занули */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs text-zinc-400">Ново реално салдо (€)</label>
            <button
              type="button"
              onClick={() => setTarget('0.00')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              Занули (0,00 €)
            </button>
          </div>
          <input
            type="text"
            inputMode="decimal"
            autoFocus
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="w-full rounded-2xl bg-white/[0.05] border border-white/[0.12] px-4 py-3 text-2xl font-bold text-white tabular-nums outline-none focus:border-emerald-400"
          />
          {Math.abs(diff) >= 0.01 && (
            <p className="text-xs text-zinc-400">
              Разлика:{' '}
              <span className={diff > 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {diff > 0 ? '+' : ''}
                {fmtEur(diff)}
              </span>
            </p>
          )}
        </div>

        {/* Избор на режим */}
        <div className="space-y-2.5">
          <p className="text-xs text-zinc-400">Как да отразим промяната?</p>

          <button
            type="button"
            onClick={() => setMode('static')}
            className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
              mode === 'static'
                ? 'bg-emerald-500/15 border-emerald-400/60'
                : 'bg-white/[0.02] border-white/[0.07] hover:bg-white/[0.04]'
            }`}
          >
            <Eraser className={`w-4 h-4 mt-0.5 shrink-0 ${mode === 'static' ? 'text-emerald-400' : 'text-zinc-500'}`} />
            <div>
              <p className="text-sm font-semibold text-white">Статично (без история)</p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Променя началното салдо без да добавя транзакция. Идеално за зануляване на стотинки и центове.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMode('adjustment')}
            className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
              mode === 'adjustment'
                ? 'bg-sky-500/15 border-sky-400/60'
                : 'bg-white/[0.02] border-white/[0.07] hover:bg-white/[0.04]'
            }`}
          >
            <History className={`w-4 h-4 mt-0.5 shrink-0 ${mode === 'adjustment' ? 'text-sky-400' : 'text-zinc-500'}`} />
            <div>
              <p className="text-sm font-semibold text-white">Добави като Modified Balance</p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Записва корекционна транзакция в историята за одитна следа.
              </p>
            </div>
          </button>
        </div>

        {mode === 'adjustment' && (
          <div>
            <label className="text-xs text-zinc-400 block mb-1">Бележка (по избор)</label>
            <input
              type="text"
              placeholder="Modified Balance"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] px-3 py-2 text-sm text-white outline-none"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm disabled:opacity-50 transition"
        >
          {saving ? 'Записване...' : 'Приложи корекцията'}
        </button>
      </form>
    </div>
  );
}
