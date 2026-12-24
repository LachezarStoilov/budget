'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Loader2, Send } from 'lucide-react';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface PushNotificationToggleProps {
  onStatusMessage?: (msg: string) => void;
  onErrorMessage?: (msg: string) => void;
}

export default function PushNotificationToggle({
  onStatusMessage,
  onErrorMessage,
}: PushNotificationToggleProps) {
  const [supported, setSupported] = useState(false);
  const [needsHomeScreen, setNeedsHomeScreen] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [ready, setReady] = useState(false);

  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';

  useEffect(() => {
    let active = true;

    async function checkState() {
      if (typeof window === 'undefined') return;

      const ua = window.navigator.userAgent || '';
      const isIos = /iPad|iPhone|iPod/.test(ua);
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

      if (isIos && !isStandalone) {
        if (active) {
          setNeedsHomeScreen(true);
          setReady(true);
        }
        return;
      }

      const hasApis =
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window;

      if (!hasApis) {
        if (active) {
          setSupported(false);
          setReady(true);
        }
        return;
      }

      if (active) {
        setSupported(true);
        setPermissionDenied(Notification.permission === 'denied');
      }

      try {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const existingSub = reg ? await reg.pushManager.getSubscription() : null;
        if (active) {
          setSubscribed(Boolean(existingSub));
        }
      } catch {
        // Игнорираме при липса на активен SW
      } finally {
        if (active) setReady(true);
      }
    }

    void checkState();
    return () => {
      active = false;
    };
  }, []);

  async function handleEnable() {
    if (!vapidPublicKey) {
      onErrorMessage?.('Липсва NEXT_PUBLIC_VAPID_PUBLIC_KEY в конфигурацията.');
      return;
    }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPermissionDenied(perm === 'denied');
        onErrorMessage?.(
          perm === 'denied'
            ? 'Известията са блокирани от браузъра/iOS. Разреши ги от Settings → Notifications.'
            : 'Не беше дадено разрешение за известия.'
        );
        return;
      }

      setPermissionDenied(false);
      let reg = await navigator.serviceWorker.getRegistration('/');
      if (!reg) {
        reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      }
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Неуспешен запис на известията.');
      }

      setSubscribed(true);
      onStatusMessage?.('Известията и баджът за Inbox са включени за това устройство!');
    } catch (err) {
      onErrorMessage?.(err instanceof Error ? err.message : 'Грешка при включване на известия.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = reg ? await reg.pushManager.getSubscription() : null;

      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe();
      }

      const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
      if (typeof nav.clearAppBadge === 'function') {
        nav.clearAppBadge().catch(() => {});
      }

      setSubscribed(false);
      onStatusMessage?.('Известията за това устройство са изключени.');
    } catch (err) {
      onErrorMessage?.(err instanceof Error ? err.message : 'Грешка при изключване на известия.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestPush() {
    setTesting(true);
    try {
      const res = await fetch('/api/push/test', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { error?: string; sent?: number };
      if (!res.ok) {
        throw new Error(data.error || 'Неуспешно тестово известие.');
      }
      onStatusMessage?.('Изпратено е тестово известие! Провери банера и баджа на иконката.');
    } catch (err) {
      onErrorMessage?.(err instanceof Error ? err.message : 'Грешка при тестово известие.');
    } finally {
      setTesting(false);
    }
  }

  if (!ready) return null;

  if (needsHomeScreen) {
    return (
      <span
        title="Добави BudgetFlow на Home Screen (Share → Add to Home Screen), за да включиш iPhone известия и бадж"
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] font-medium text-amber-200"
      >
        <BellOff className="w-3.5 h-3.5 shrink-0" />
        Добави на Home Screen за известия
      </span>
    );
  }

  if (!supported) return null;

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={subscribed ? handleDisable : handleEnable}
        disabled={busy}
        title={
          permissionDenied
            ? 'Известията са блокирани в настройките на браузъра'
            : subscribed
            ? 'Изключи Push известията за това устройство'
            : 'Включи Push известия + бадж на иконката при нов Inbox запис'
        }
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition disabled:opacity-50 ${
          subscribed
            ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/35 text-emerald-200'
            : permissionDenied
            ? 'bg-rose-500/10 border-rose-400/30 text-rose-300'
            : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-200'
        }`}
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : subscribed ? (
          <BellRing className="w-3.5 h-3.5 text-emerald-300" />
        ) : (
          <Bell className="w-3.5 h-3.5" />
        )}
        <span>{subscribed ? 'Известия: ВКЛ.' : 'Включи известия'}</span>
      </button>

      {subscribed && (
        <button
          type="button"
          onClick={handleTestPush}
          disabled={testing}
          title="Изпрати тестово известие + бадж 1"
          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-300 transition disabled:opacity-50"
        >
          {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">Тест</span>
        </button>
      )}
    </div>
  );
}
