'use client';

import { useEffect, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';

export type AppTheme = 'dark' | 'light';

const STORAGE_KEY = 'budgetflow-theme';

function applyThemeToDom(theme: AppTheme) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'light' ? '#e8eaf2' : '#07080d');
  }
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<AppTheme | null>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const current: AppTheme = saved === 'light' ? 'light' : 'dark';
    setTheme(current);
    applyThemeToDom(current);

    function onThemeChange() {
      const latest = window.localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
      setTheme(latest);
      applyThemeToDom(latest);
    }

    window.addEventListener('budgetflow:theme-changed', onThemeChange);
    return () => window.removeEventListener('budgetflow:theme-changed', onThemeChange);
  }, []);

  function selectTheme(next: AppTheme) {
    window.localStorage.setItem(STORAGE_KEY, next);
    applyThemeToDom(next);
    setTheme(next);
    window.dispatchEvent(new Event('budgetflow:theme-changed'));
  }

  const current = theme ?? 'dark';

  return (
    <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5">
        <Palette className="w-5 h-5 text-emerald-400 shrink-0" />
        <div>
          <h2 className="text-base font-semibold text-white">Външен вид (Скин)</h2>
          <p className="text-xs text-zinc-400">
            Избери тема за това устройство — промяната се запазва автоматично
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => selectTheme('dark')}
          className={`text-left rounded-2xl p-4 border transition flex items-center justify-between gap-3 ${
            current === 'dark'
              ? 'bg-emerald-500/15 border-emerald-400/40'
              : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="bf-keep-dark w-10 h-10 rounded-xl bg-[#07080d] border border-white/15 flex items-center justify-center shrink-0">
              <Moon className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Тъмен скин</p>
              <p className="text-xs text-zinc-400">Оригиналната тъмна тема</p>
            </div>
          </div>
          {current === 'dark' && (
            <span className="w-6 h-6 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0">
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => selectTheme('light')}
          className={`text-left rounded-2xl p-4 border transition flex items-center justify-between gap-3 ${
            current === 'light'
              ? 'bg-emerald-500/15 border-emerald-400/40'
              : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#eef0f6] via-[#e9dff4] to-[#d6eaf8] border border-black/10 flex items-center justify-center shrink-0">
              <Sun className="w-4 h-4 text-amber-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Светъл „Frosted“</p>
              <p className="text-xs text-zinc-400">Меко пастелно стъкло</p>
            </div>
          </div>
          {current === 'light' && (
            <span className="w-6 h-6 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0">
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
