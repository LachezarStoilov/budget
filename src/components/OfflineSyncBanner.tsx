'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { WifiOff, RefreshCw, CheckCircle2, CloudUpload } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  OFFLINE_QUEUE_EVENT,
  getOfflineQueue,
  syncOfflineQueue,
} from '@/lib/offlineQueue';

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getOnlineSnapshot() {
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

function getServerOnlineSnapshot() {
  return true;
}

function subscribeQueue(callback: () => void) {
  window.addEventListener(OFFLINE_QUEUE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(OFFLINE_QUEUE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function getQueueCountSnapshot() {
  return getOfflineQueue().length;
}

function getServerQueueCountSnapshot() {
  return 0;
}

export default function OfflineSyncBanner() {
  const supabase = useMemo(() => createClient(), []);
  const syncingRef = useRef(false);

  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const pendingCount = useSyncExternalStore(
    subscribeQueue,
    getQueueCountSnapshot,
    getServerQueueCountSnapshot
  );

  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const triggerSync = useCallback(async () => {
    if (syncingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (getOfflineQueue().length === 0) return;

    syncingRef.current = true;
    setSyncing(true);
    try {
      const res = await syncOfflineQueue(supabase);
      if (res.syncedCount > 0) {
        const msg =
          res.syncedCount === 1
            ? 'Синхронизиран 1 офлайн запис'
            : `Синхронизирани ${res.syncedCount} офлайн записа`;
        setToast(msg);
        setTimeout(() => setToast(null), 4000);
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [supabase]);

  useEffect(() => {
    if (isOnline && pendingCount > 0) {
      const timer = setTimeout(() => {
        void triggerSync();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isOnline, pendingCount, triggerSync]);

  if (isOnline && pendingCount === 0 && !toast) {
    return null;
  }

  return (
    <div className="mb-4 space-y-2 min-w-0">
      {!isOnline && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="leading-snug">
              Офлайн режим — новите записи ще се синхронизират автоматично
            </span>
          </div>
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-100 font-bold shrink-0 tabular-nums">
              {pendingCount}
            </span>
          )}
        </div>
      )}

      {isOnline && pendingCount > 0 && (
        <div className="rounded-2xl bg-sky-500/15 border border-sky-400/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-100">
          <div className="flex items-center gap-2 min-w-0">
            <CloudUpload className="w-4 h-4 text-sky-300 shrink-0" />
            <span>
              Има {pendingCount === 1 ? '1 чакащ офлайн запис' : `${pendingCount} чакащи офлайн записа`} за качване.
            </span>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void triggerSync()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold text-xs transition disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Синхронизиране...' : `Синхронизирай сега (${pendingCount})`}
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
