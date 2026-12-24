import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import { findDuplicateByExternalHash, findFuzzyDuplicate } from '@/lib/duplicates';
import { sendPushToHousehold } from '@/lib/webPush';

const BGN_TO_EUR_RATE = 1.95583;

interface IngestEmailBody {
  emailId?: string;
  subject?: string;
  body?: string;
  receivedAt?: string;
  sender?: string;
}

interface ParsedEmailResult {
  is_transaction?: boolean;
  type?: 'expense' | 'income';
  original_amount?: number | string | null;
  original_currency?: string | null;
  amount_eur?: number | string | null;
  merchant?: string | null;
  occurred_at?: string | null;
  account_id?: string | null;
  suggested_category_id?: string | null;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseNumeric(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/\s+/g, '').replace(',', '.');
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeIsoDate(candidate: string | null | undefined, fallback?: string): string {
  for (const val of [candidate, fallback]) {
    if (!val) continue;
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  return new Date().toISOString();
}

export async function POST(req: Request) {
  try {
    // 1. Проверка на x-ingest-secret
    const expectedSecret = process.env.INGEST_SECRET;
    const providedSecret = req.headers.get('x-ingest-secret') ?? '';
    if (!expectedSecret || !providedSecret || !safeEqual(providedSecret, expectedSecret)) {
      return NextResponse.json({ error: 'Неоторизирана заявка.' }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const householdId = process.env.DEFAULT_HOUSEHOLD_ID;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    if (!supabaseUrl || !serviceRoleKey || !householdId) {
      return NextResponse.json(
        { error: 'Липсва сървърна конфигурация (Supabase / DEFAULT_HOUSEHOLD_ID).' },
        { status: 500 }
      );
    }
    if (!geminiApiKey) {
      return NextResponse.json({ error: 'Липсва GEMINI_API_KEY.' }, { status: 500 });
    }

    const payload = (await req.json()) as IngestEmailBody;
    const emailId = String(payload.emailId ?? '').trim();
    const subject = String(payload.subject ?? '').trim();
    const body = String(payload.body ?? '').trim();
    const receivedAt = payload.receivedAt ? String(payload.receivedAt).trim() : undefined;
    const sender = String(payload.sender ?? '').trim();

    if (!emailId) {
      return NextResponse.json({ error: 'Липсва emailId.' }, { status: 400 });
    }
    if (!subject && !body) {
      return NextResponse.json({ error: 'Празен имейл (липсват subject и body).' }, { status: 400 });
    }

    // 2. Сървърен Supabase клиент със service role key (само за този маршрут)
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const externalHash = `email:${emailId}`;

    // 3. Точна проверка по external_hash
    const existingHash = await findDuplicateByExternalHash(supabase, householdId, externalHash);
    if (existingHash.exists) {
      return NextResponse.json({
        status: 'already_exists',
        source: existingHash.source,
        id: existingHash.id,
        external_hash: externalHash,
      });
    }

    // 4. Зареждане на контекст на домакинството (сметки, категории, подсказки)
    const [accRes, catRes, sugRes] = await Promise.all([
      supabase
        .from('accounts')
        .select('id, name, account_type')
        .eq('household_id', householdId)
        .eq('is_archived', false)
        .order('sort_order'),
      supabase
        .from('categories')
        .select('id, parent_id, name, type')
        .eq('household_id', householdId)
        .eq('is_archived', false)
        .order('sort_order'),
      supabase
        .from('note_suggestions')
        .select('note, category_id, account_id, type, freq')
        .eq('household_id', householdId)
        .order('freq', { ascending: false })
        .limit(80),
    ]);

    const accounts = (accRes.data ?? []) as Array<{ id: string; name: string; account_type: string }>;
    const categories = (catRes.data ?? []) as Array<{
      id: string;
      parent_id: string | null;
      name: string;
      type: 'expense' | 'income';
    }>;
    const suggestions = (sugRes.data ?? []) as Array<{
      note: string;
      category_id: string | null;
      account_id: string | null;
      type: string;
      freq: number;
    }>;

    const catById = new Map(categories.map((c) => [c.id, c]));
    const accountIds = new Set(accounts.map((a) => a.id));
    const categoryContext = categories.map((c) => {
      const parent = c.parent_id ? catById.get(c.parent_id) : null;
      return {
        id: c.id,
        name: parent ? `${parent.name} > ${c.name}` : c.name,
        type: c.type,
      };
    });

    // 5. Извличане на данни от имейла с Gemini (gemini-3.5-flash-lite)
    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const systemInstruction = `Ти си интелигентен парсер на банкови и картови имейл известия за семейно бюджетно приложение в EUR.

Определи дали имейлът представлява реална финансова транзакция (плащане с карта, ПОС терминал, онлайн плащане, банков превод, получена заплата/приход, възстановена сума).
Ако имейлът НЕ е транзакция (напр. реклама, промоция, OTP код за вход, 3DS потвърждение без извършено плащане, месечно извлечение/напомняне, информационен бюлетин), върни "is_transaction": false.

Правила за суми и валути:
- Извлечи "original_amount" (положително число) и "original_currency" (3-буквен ISO код, напр. "EUR", "BGN", "USD").
- Ако оригиналната валута е BGN (лева / лв.), преизчисли "amount_eur" = original_amount / 1.95583, закръглено до 2 знака.
- Ако валутата е EUR, "amount_eur" = original_amount.
- Ако е друга валута и в имейла пише равностойност в EUR или BGN, използвай нея за "amount_eur" (или приблизителната EUR стойност).
- "merchant" трябва да е чистото и кратко име на търговеца или описанието (напр. "Lidl", "OMV", "A1", "DM Bulgaria").
- "occurred_at" в ISO 8601 формат (ако в имейла има точна дата/час на транзакцията, използвай нея; иначе използвай receivedAt).
- "account_id": избери най-подходящото ID от списъка accounts (по име на банка/карта/титуляр/последни цифри), или null ако не може да се определи.
- "suggested_category_id": избери най-подходящото ID от списъка categories, като се учиш от note_suggestions (предишни записи на потребителя). Избирай подкатегория, когато има подходяща.

Върни САМО валиден JSON обект:
{
  "is_transaction": true,
  "type": "expense" | "income",
  "original_amount": 45.50,
  "original_currency": "BGN",
  "amount_eur": 23.26,
  "merchant": "Lidl",
  "occurred_at": "2026-12-18T14:30:00Z",
  "account_id": "UUID или null",
  "suggested_category_id": "UUID или null"
}`;

    const truncatedBody = body.slice(0, 6000);
    const userPrompt = `Налични сметки: ${JSON.stringify(accounts)}
Налични категории: ${JSON.stringify(categoryContext)}
Предишни бележки и категории (note_suggestions): ${JSON.stringify(suggestions.slice(0, 60))}

Имейл данни:
Подател (sender): ${sender || 'неизвестен'}
Дата на получаване (receivedAt): ${receivedAt || 'неизвестна'}
Тема (subject): ${subject || '(няма тема)'}
Съдържание (body):
${truncatedBody}`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    });

    const rawText = (response.text ?? '{}').replace(/^```json\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(rawText) as ParsedEmailResult;

    if (!parsed.is_transaction) {
      return NextResponse.json({
        status: 'ignored',
        reason: 'not_a_transaction',
        external_hash: externalHash,
      });
    }

    const txType: 'expense' | 'income' = parsed.type === 'income' ? 'income' : 'expense';
    const rawCurrency = (parsed.original_currency ?? 'EUR').toString().trim().toUpperCase();
    const normalizedCurrency =
      rawCurrency === 'ЛВ' || rawCurrency === 'ЛВ.' || rawCurrency === 'BGN' ? 'BGN' : rawCurrency || 'EUR';

    const originalAmountRaw = parseNumeric(parsed.original_amount);
    let amountEurRaw = parseNumeric(parsed.amount_eur);

    if (normalizedCurrency === 'BGN' && originalAmountRaw != null && originalAmountRaw > 0) {
      // Гарантираме точния фиксиран курс BGN -> EUR (1.95583)
      amountEurRaw = round2(originalAmountRaw / BGN_TO_EUR_RATE);
    } else if ((amountEurRaw == null || amountEurRaw <= 0) && originalAmountRaw != null && originalAmountRaw > 0) {
      amountEurRaw = round2(originalAmountRaw);
    }

    if (amountEurRaw == null || amountEurRaw <= 0) {
      return NextResponse.json({
        status: 'ignored',
        reason: 'invalid_amount',
        external_hash: externalHash,
      });
    }

    const amountEur = round2(Math.abs(amountEurRaw));
    const originalAmount = originalAmountRaw != null ? round2(Math.abs(originalAmountRaw)) : amountEur;
    const merchant = (parsed.merchant ?? '').toString().trim() || subject.slice(0, 120) || 'Картова транзакция';
    const occurredIso = normalizeIsoDate(parsed.occurred_at, receivedAt);

    const validAccountId =
      parsed.account_id && accountIds.has(parsed.account_id) ? parsed.account_id : null;
    const validCategoryId =
      parsed.suggested_category_id && catById.has(parsed.suggested_category_id)
        ? parsed.suggested_category_id
        : null;

    // 6. Fuzzy проверка за вероятен дубликат в transactions (±0.02 EUR, ±48 часа)
    // Не отказваме тихомълком — записваме в pending_transactions с duplicate_of_tx_id
    const fuzzyDuplicate = await findFuzzyDuplicate(supabase, {
      householdId,
      accountId: validAccountId,
      type: txType,
      amountEur,
      occurredAt: occurredIso,
    });

    // 7. Проверка за съвпадение с неплатено събитие в cashflow_plans за същия месец (±15%)
    const yearMonth = occurredIso.slice(0, 7);
    let matchedPlanId: string | null = null;
    const { data: openPlans } = await supabase
      .from('cashflow_plans')
      .select('id, amount_eur, title, type')
      .eq('household_id', householdId)
      .eq('year_month', yearMonth)
      .eq('type', txType)
      .eq('status', 'planned');

    if (openPlans && openPlans.length > 0) {
      const candidates = (openPlans as Array<{ id: string; amount_eur: number; title: string }>)
        .filter((p) => {
          const planAmt = Math.abs(Number(p.amount_eur));
          if (!planAmt || planAmt <= 0) return false;
          return Math.abs(planAmt - amountEur) / planAmt <= 0.15;
        })
        .sort(
          (a, b) =>
            Math.abs(Math.abs(Number(a.amount_eur)) - amountEur) -
            Math.abs(Math.abs(Number(b.amount_eur)) - amountEur)
        );
      if (candidates[0]) {
        matchedPlanId = candidates[0].id;
      }
    }

    // 8. Запис в pending_transactions
    const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 500) || null;
    const { data: inserted, error: insertError } = await supabase
      .from('pending_transactions')
      .insert({
        household_id: householdId,
        occurred_at: occurredIso,
        type: txType,
        amount_eur: amountEur,
        original_amount: originalAmount,
        original_currency: normalizedCurrency,
        merchant,
        raw_subject: subject.slice(0, 300) || null,
        raw_snippet: snippet,
        account_id: validAccountId,
        suggested_category_id: validCategoryId,
        external_hash: externalHash,
        duplicate_of_tx_id: fuzzyDuplicate?.id ?? null,
        matched_plan_id: matchedPlanId,
        status: 'pending',
      })
      .select('id')
      .single();

    if (insertError) {
      // Уникален индекс при паралелна заявка -> already_exists
      if (insertError.code === '23505') {
        return NextResponse.json({
          status: 'already_exists',
          external_hash: externalHash,
        });
      }
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    // 9. Web Push известие + обновяване на App Badge на iPhone / PWA
    let pushResult: { sent: number; failed: number; removed: number } | null = null;
    try {
      const { count: pendingCount } = await supabase
        .from('pending_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('household_id', householdId)
        .eq('status', 'pending');

      const badgeCount = Math.max(1, typeof pendingCount === 'number' ? pendingCount : 1);
      const sign = txType === 'income' ? '+' : '-';
      const title = fuzzyDuplicate
        ? 'BudgetFlow • Вероятен дубликат в Inbox'
        : 'BudgetFlow • Нова транзакция в Inbox';

      pushResult = await sendPushToHousehold(supabase, householdId, {
        title,
        body: `${merchant} • ${sign}${amountEur.toFixed(2)} €`,
        url: '/inbox',
        badge: badgeCount,
        tag: 'budgetflow-inbox',
      });
    } catch {
      // Push грешка не трябва да проваля приемането на имейла
    }

    return NextResponse.json({
      status: 'created',
      id: inserted?.id ?? null,
      external_hash: externalHash,
      amount_eur: amountEur,
      merchant,
      duplicate_of_tx_id: fuzzyDuplicate?.id ?? null,
      matched_plan_id: matchedPlanId,
      push: pushResult,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Грешка при обработка на имейла.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
