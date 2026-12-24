'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutGrid,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  LogOut,
  Wallet,
  TrendingUp,
  FolderKanban,
  BarChart3,
  Inbox,
  Plane,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Tag } from '@/lib/types';
import { getAutoTagsForDate } from '@/lib/autoTag';
import OfflineSyncBanner from '@/components/OfflineSyncBanner';

const navItems = [
  { href: '/', label: 'Табло', icon: LayoutGrid },
  { href: '/inbox', label: 'Входящи', icon: Inbox },
  { href: '/transactions', label: 'История', icon: ReceiptText },
  { href: '/projects', label: 'Проекти', icon: FolderKanban },
  { href: '/cashflow', label: 'Cash Flow', icon: TrendingUp },
  { href: '/analytics', label: 'Анализи', icon: BarChart3 },
  { href: '/settings', label: 'Настройки', icon: SlidersHorizontal },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [pendingInboxCount, setPendingInboxCount] = useState(0);
  const [inboxCountLoaded, setInboxCountLoaded] = useState(false);
  const [activeAutoTags, setActiveAutoTags] = useState<Tag[]>([]);

  const loadActiveAutoTags = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const { data } = await supabase
        .from('tags')
        .select('*')
        .eq('is_active', true)
        .or('auto_tag_active.eq.true,auto_tag_by_dates.eq.true');
      if (data) {
        setActiveAutoTags(getAutoTagsForDate(data as Tag[], new Date()));
      }
    } catch {
      // Игнорираме при офлайн
    }
  }, [supabase]);

  const loadInboxCount = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const { count } = await supabase
        .from('pending_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (typeof count === 'number') {
        setPendingInboxCount(count);
        setInboxCountLoaded(true);
      }
    } catch {
      // Игнорираме грешка при офлайн
    }
  }, [supabase]);

  useEffect(() => {
    let active = true;
    async function fetchCount() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const { count } = await supabase
          .from('pending_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending');
        if (active && typeof count === 'number') {
          setPendingInboxCount(count);
          setInboxCountLoaded(true);
        }
      } catch {
        // Игнорираме грешка при офлайн
      }
    }
    void fetchCount();
    void loadActiveAutoTags();
    return () => {
      active = false;
    };
  }, [supabase, pathname, loadActiveAutoTags]);

  // Синхронизира червения бадж на иконката на iPhone / PWA с броя чакащи в Inbox
  useEffect(() => {
    if (!inboxCountLoaded || typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (pendingInboxCount > 0 && typeof nav.setAppBadge === 'function') {
      nav.setAppBadge(pendingInboxCount).catch(() => {});
    } else if (pendingInboxCount === 0 && typeof nav.clearAppBadge === 'function') {
      nav.clearAppBadge().catch(() => {});
    }
  }, [pendingInboxCount, inboxCountLoaded]);

  useEffect(() => {
    function handleUpdate() {
      loadInboxCount();
    }
    function handleAutoTagUpdate() {
      void loadActiveAutoTags();
    }
    window.addEventListener('budgetflow:inbox-updated', handleUpdate);
    window.addEventListener('budgetflow:autotag-updated', handleAutoTagUpdate);
    window.addEventListener('focus', handleUpdate);
    window.addEventListener('online', handleUpdate);
    return () => {
      window.removeEventListener('budgetflow:inbox-updated', handleUpdate);
      window.removeEventListener('budgetflow:autotag-updated', handleAutoTagUpdate);
      window.removeEventListener('focus', handleUpdate);
      window.removeEventListener('online', handleUpdate);
    };
  }, [loadInboxCount, loadActiveAutoTags]);

  async function stopManualAutoTag(tagId: string) {
    await supabase.from('tags').update({ auto_tag_active: false }).eq('id', tagId);
    window.dispatchEvent(new Event('budgetflow:autotag-updated'));
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="bf-app-shell min-h-screen w-full max-w-full bg-[#07080d] text-zinc-100 relative overflow-x-clip">
      <div className="bf-top-glow pointer-events-none fixed inset-x-0 -top-40 h-96 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.12),_transparent_65%)]" />

      {/* MOBILE TOP BAR */}
      <header
        className="bf-mobile-header md:hidden sticky top-0 z-40 w-full bg-[#07080d]/95 backdrop-blur-xl border-b border-white/[0.06] px-3.5 pb-2.5 flex items-center justify-between"
        style={{ paddingTop: 'calc(0.625rem + env(safe-area-inset-top, 0px))' }}
      >
        <Link href="/" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center">
            <Wallet className="w-4 h-4 text-zinc-950" />
          </div>
          <span className="font-bold text-sm text-white">BudgetFlow</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <Link
            href="/inbox"
            aria-label="Входящи"
            className={`relative p-2 rounded-xl border transition ${
              pathname === '/inbox'
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
            }`}
          >
            <Inbox className="w-4 h-4" />
            {pendingInboxCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-extrabold flex items-center justify-center shadow shadow-amber-500/40 tabular-nums">
                {pendingInboxCount > 99 ? '99+' : pendingInboxCount}
              </span>
            )}
          </Link>
          <Link
            href="/analytics"
            aria-label="Анализи"
            className={`p-2 rounded-xl border transition ${
              pathname === '/analytics'
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
          </Link>
          <Link
            href="/settings"
            aria-label="Настройки"
            className={`p-2 rounded-xl border transition ${
              pathname === '/settings'
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </Link>
          <button
            onClick={handleLogout}
            aria-label="Изход"
            className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-zinc-400 hover:text-rose-400"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex min-h-screen w-full max-w-full overflow-x-clip relative z-10">
        {/* DESKTOP SIDEBAR */}
        <aside className="bf-desktop-sidebar hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-white/[0.06] bg-[#0b0d14]/90 backdrop-blur-xl px-4 py-6">
          <div className="flex items-center gap-3 px-2 mb-8">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <Wallet className="w-5 h-5 text-zinc-950" />
            </div>
            <div>
              <p className="font-bold tracking-tight text-white leading-tight">BudgetFlow</p>
              <p className="text-[11px] text-zinc-400">Семеен портфейл • EUR</p>
            </div>
          </div>

          <Link
            href="/add"
            className="mb-6 flex items-center justify-center gap-2 w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-semibold text-sm shadow-lg shadow-emerald-500/20 transition"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Нова транзакция
          </Link>

          <nav className="space-y-1 flex-1">
            {navItems.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              const isInbox = href === '/inbox';
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                    active
                      ? 'bf-nav-active bg-white/[0.08] text-white shadow-inner border border-white/[0.06]'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : ''}`} />
                    {label}
                  </span>
                  {isInbox && pendingInboxCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-zinc-950 text-[11px] font-extrabold flex items-center justify-center tabular-nums">
                      {pendingInboxCount > 99 ? '99+' : pendingInboxCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
          >
            <LogOut className="w-4 h-4" />
            Изход
          </button>
        </aside>

        {/* ОСНОВНО СЪДЪРЖАНИЕ (min-w-0 w-full фиксира Safari/iOS overflow) */}
        <main className="flex-1 min-w-0 w-full md:pl-64 pb-28 md:pb-10">
          <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8">
            <OfflineSyncBanner />
            {activeAutoTags.length > 0 && (
              <div className="mb-4 rounded-2xl bg-sky-500/10 border border-sky-400/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <Plane className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="text-sky-200 font-medium">
                    Авто-тагване на разходи:
                  </span>
                  {activeAutoTags.map((t) => (
                    <span
                      key={t.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 font-semibold"
                    >
                      #{t.name}
                      {t.auto_tag_active && (
                        <button
                          type="button"
                          onClick={() => stopManualAutoTag(t.id)}
                          title="Спри ръчното авто-тагване"
                          className="ml-0.5 hover:text-rose-300"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <Link href="/settings" className="text-[11px] text-sky-300 hover:underline shrink-0">
                  Настройки
                </Link>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>

      {/* MOBILE FLOATING GLASS DOCK */}
      <nav
        className="md:hidden fixed inset-x-3 z-50"
        style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="bf-mobile-dock max-w-md mx-auto bg-[#12151f]/95 backdrop-blur-xl border border-white/[0.09] rounded-3xl px-2 py-2 shadow-2xl shadow-black/60 grid grid-cols-5 items-center">
          <Link
            href="/"
            className={`flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
              pathname === '/' ? 'text-emerald-400' : 'text-zinc-400'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            Табло
          </Link>

          <Link
            href="/transactions"
            className={`flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
              pathname === '/transactions' ? 'text-emerald-400' : 'text-zinc-400'
            }`}
          >
            <ReceiptText className="w-5 h-5" />
            История
          </Link>

          <div className="flex justify-center">
            <Link
              href="/add"
              aria-label="Нова транзакция"
              className="-mt-7 w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-zinc-950 flex items-center justify-center shadow-lg shadow-emerald-500/35 active:scale-95 transition"
            >
              <Plus className="w-7 h-7 stroke-[2.5]" />
            </Link>
          </div>

          <Link
            href="/projects"
            className={`flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
              pathname === '/projects' ? 'text-emerald-400' : 'text-zinc-400'
            }`}
          >
            <FolderKanban className="w-5 h-5" />
            Проекти
          </Link>

          <Link
            href="/cashflow"
            className={`flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
              pathname === '/cashflow' ? 'text-emerald-400' : 'text-zinc-400'
            }`}
          >
            <TrendingUp className="w-5 h-5" />
            Cash Flow
          </Link>
        </div>
      </nav>
    </div>
  );
}
