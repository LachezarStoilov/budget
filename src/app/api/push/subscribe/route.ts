import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

interface SubscribeBody {
  endpoint?: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'Неоторизиран достъп.' }, { status: 401 });
    }

    const body = (await req.json()) as SubscribeBody;
    const endpoint = String(body.endpoint ?? '').trim();
    const p256dh = String(body.keys?.p256dh ?? '').trim();
    const auth = String(body.keys?.auth ?? '').trim();

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { error: 'Невалиден push абонамент (липсват endpoint или keys).' },
        { status: 400 }
      );
    }

    const { data: membership, error: memErr } = await supabase
      .from('household_members')
      .select('household_id')
      .eq('user_id', user.id)
      .limit(1)
      .single();

    if (memErr || !membership?.household_id) {
      return NextResponse.json({ error: 'Не е намерено домакинство.' }, { status: 400 });
    }

    const userAgent = req.headers.get('user-agent')?.slice(0, 300) ?? null;

    const { error: upsertErr } = await supabase.from('push_subscriptions').upsert(
      {
        household_id: membership.household_id,
        user_id: user.id,
        endpoint,
        p256dh,
        auth,
        user_agent: userAgent,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' }
    );

    if (upsertErr) {
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Грешка при запис на известията.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'Неоторизиран достъп.' }, { status: 401 });
    }

    const body = (await req.json()) as { endpoint?: string };
    const endpoint = String(body.endpoint ?? '').trim();

    if (!endpoint) {
      return NextResponse.json({ error: 'Липсва endpoint.' }, { status: 400 });
    }

    const { error: delErr } = await supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', endpoint)
      .eq('user_id', user.id);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Грешка при изтриване на абонамента.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
