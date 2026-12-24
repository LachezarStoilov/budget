import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isWebPushConfigured, sendPushToSubscriptions } from '@/lib/webPush';

export async function POST() {
  try {
    if (!isWebPushConfigured()) {
      return NextResponse.json(
        { error: 'Липсват VAPID ключове на сървъра.' },
        { status: 500 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'Неоторизиран достъп.' }, { status: 401 });
    }

    const [subsRes, countRes] = await Promise.all([
      supabase
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', user.id),
      supabase
        .from('pending_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending'),
    ]);

    const subs = subsRes.data ?? [];
    if (subs.length === 0) {
      return NextResponse.json(
        { error: 'Няма активен абонамент за това устройство.' },
        { status: 400 }
      );
    }

    const pendingCount = typeof countRes.count === 'number' ? countRes.count : 0;
    const badgeCount = Math.max(1, pendingCount);

    const result = await sendPushToSubscriptions(supabase, subs, {
      title: 'BudgetFlow • Тест на Входящи',
      body:
        pendingCount > 0
          ? `Имаш ${pendingCount} чакащи транзакции за преглед в Inbox.`
          : 'Известията и баджът върху иконката работят отлично!',
      url: '/inbox',
      badge: badgeCount,
      tag: 'budgetflow-inbox-test',
    });

    return NextResponse.json({ ok: result.sent > 0, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Грешка при тестово известие.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
