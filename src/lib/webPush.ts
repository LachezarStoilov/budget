import * as webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  badge?: number;
  tag?: string;
}

interface StoredSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

let vapidConfigured = false;

export function isWebPushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:budgetflow@example.com';

  if (!publicKey || !privateKey) return false;

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export async function sendPushToSubscriptions(
  supabase: SupabaseClient,
  subscriptions: StoredSubscription[],
  payload: PushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!ensureVapidConfigured() || subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? '/inbox',
    badge: typeof payload.badge === 'number' ? payload.badge : 1,
    tag: payload.tag ?? 'budgetflow-inbox',
  });

  const expiredIds: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          serialized,
          { TTL: 60 * 60 * 12 } // 12 часа
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await supabase.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return { sent, failed, removed: expiredIds.length };
}

export async function sendPushToHousehold(
  supabase: SupabaseClient,
  householdId: string,
  payload: PushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!isWebPushConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('household_id', householdId);

  if (error || !data || data.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  return sendPushToSubscriptions(supabase, data as StoredSubscription[], payload);
}
