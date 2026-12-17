'use client';

import { useState } from 'react';
import { Sparkles, Send, Check, Loader2, Wand2 } from 'lucide-react';
import { fmtEur } from '@/lib/types';

export type CopilotAction =
  | {
      kind: 'add_plan';
      title: string;
      type: 'expense' | 'income';
      amount_eur: number;
      year_month: string;
      category_id?: string | null;
    }
  | {
      kind: 'add_rule';
      name: string;
      type: 'expense' | 'income';
      amount_eur: number;
      day_of_month: number;
      already_passed_this_month?: boolean;
      total_installments?: number | null;
      paid_installments?: number;
      end_date?: string | null;
      category_id?: string | null;
      account_id?: string | null;
    }
  | {
      kind: 'set_variable_budget';
      amount_eur: number;
    }
  | {
      kind: 'create_project';
      name: string;
      budget_eur: number;
      cashflow_month: string;
      tag_type?: string;
    };

interface Props {
  context: Record<string, unknown>;
  onExecuteActions: (actions: CopilotAction[]) => Promise<void>;
}

const QUICK_PROMPTS = [
  'Анализирай Cash Flow-а за 6 месеца — къде е рискът?',
  'Добави Каско 600€ за юни 2027',
  'Сметни какво става ако променливите разходи са 2000€/мес.',
];

export default function AiCashflowCopilot({ context, onExecuteActions }: Props) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [actions, setActions] = useState<CopilotAction[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function ask(textToSend?: string) {
    const q = (textToSend ?? prompt).trim();
    if (!q) return;

    setLoading(true);
    setError(null);
    setReply(null);
    setActions([]);

    try {
      const res = await fetch('/api/ai/cashflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: q, context }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Грешка от AI.');
      setReply(data.reply);
      setActions(data.actions ?? []);
      if (!textToSend) setPrompt('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Грешка при връзка с Gemini.');
    } finally {
      setLoading(false);
    }
  }

  async function handleApply() {
    if (actions.length === 0) return;
    setApplying(true);
    await onExecuteActions(actions);
    setApplying(false);
    setActions([]);
  }

  function describeAction(a: CopilotAction) {
    if (a.kind === 'add_plan') {
      return `${a.type === 'income' ? '+' : '-'}${fmtEur(a.amount_eur)} • "${a.title}" за ${a.year_month}`;
    }
    if (a.kind === 'add_rule') {
      return `Правило "${a.name}" (${fmtEur(a.amount_eur)}, ден ${a.day_of_month}${
        a.already_passed_this_month ? ', минало този мес.' : ''
      })`;
    }
    if (a.kind === 'set_variable_budget') {
      return `Симулация променливи разходи → ${fmtEur(a.amount_eur)}/мес.`;
    }
    return `Нов проект #${a.name} (${fmtEur(a.budget_eur)} за ${a.cashflow_month})`;
  }

  return (
    <div className="rounded-3xl bg-gradient-to-br from-violet-500/[0.09] via-[#101422] to-emerald-500/[0.06] border border-violet-400/25 p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-violet-500/20 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-violet-300" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">AI Cash Flow Copilot</h2>
            <p className="text-[11px] text-zinc-400">
              Опиши с думи какво да добави, сметне или симулира
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          placeholder='Напр. "Сложи ипотека 850€ на 10-то число, вече е минала този месец" или "Добави почивка 2000€ юли 2027"...'
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={loading}
          className="flex-1 rounded-2xl bg-black/30 border border-white/[0.1] px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-violet-400"
        />
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="px-4 py-2.5 rounded-2xl bg-violet-500 hover:bg-violet-400 text-white font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-40 transition shrink-0"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span className="hidden sm:inline">Изпълни</span>
        </button>
      </form>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp}
            type="button"
            disabled={loading}
            onClick={() => ask(qp)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] text-zinc-300 transition"
          >
            <Wand2 className="w-3 h-3 text-violet-400" /> {qp}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3.5 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {reply && (
        <div className="rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-3">
          <p className="text-sm text-zinc-100 whitespace-pre-line leading-relaxed">{reply}</p>

          {actions.length > 0 && (
            <div className="pt-2.5 border-t border-white/[0.08] space-y-2.5">
              <p className="text-xs font-semibold text-violet-300">Предложени промени ({actions.length}):</p>
              <ul className="space-y-1 text-xs text-zinc-300">
                {actions.map((a, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span>{describeAction(a)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={applying}
                  onClick={handleApply}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs transition"
                >
                  <Check className="w-3.5 h-3.5" />
                  {applying ? 'Записване...' : 'Приложи в базата'}
                </button>
                <button
                  type="button"
                  onClick={() => setActions([])}
                  className="px-3 py-2 rounded-xl bg-white/[0.06] text-xs text-zinc-300 hover:text-white"
                >
                  Откажи
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
