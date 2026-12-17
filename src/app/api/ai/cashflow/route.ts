import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Неоторизиран достъп.' }, { status: 401 });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Липсва GEMINI_API_KEY в .env.local.' }, { status: 500 });
    }

    const { prompt, context } = await req.json();
    if (!prompt || typeof prompt !== 'string') {
      return NextResponse.json({ error: 'Празен промпт.' }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `Ти си личен финансов Cash Flow асистент за българско семейство (валута: EUR).
Днешна дата: ${context?.today ?? new Date().toISOString().slice(0, 10)}.
Текущ месец: ${context?.currentYm ?? ''}.

Получаваш реалния контекст на семейството (наличности, категории, сметки, правила, проекти и текуща прогноза).
Върни САМО валиден JSON обект със следната структура:
{
  "reply": "Кратък, конкретен и полезен отговор на български (2-5 изречения).",
  "actions": [
    // По избор (празен масив [], ако потребителят само пита за анализ или сметка):
    // 1) Еднократно планирано перо в Cash Flow:
    { "kind": "add_plan", "title": "Каско Peugeot", "type": "expense", "amount_eur": 600, "year_month": "2027-06", "category_id": "UUID или null" },
    // 2) Повтарящо се правило / кредит / заплата:
    { "kind": "add_rule", "name": "Заплата Рени", "type": "income", "amount_eur": 1800, "day_of_month": 20, "already_passed_this_month": true, "total_installments": null, "paid_installments": 0, "end_date": null, "category_id": "UUID или null", "account_id": "UUID или null" },
    // 3) Промяна на месечната симулация за променливи разходи:
    { "kind": "set_variable_budget", "amount_eur": 2200 },
    // 4) Създаване на проект с бюджет и падеж в Cash Flow:
    { "kind": "create_project", "name": "Гърция2027", "budget_eur": 2500, "cashflow_month": "2027-07", "tag_type": "trip" }
  ]
}

Правила:
- Използвай само валидни category_id и account_id от подадения контекст (или null).
- При add_rule: ако потребителят казва, че плащането/заплатата вече е минало този месец (или падежът е минал и звучи като вече получено), сложи "already_passed_this_month": true.
- Ако потребителят иска да "сметне" или "анализира", направи точни изчисления върху данните от прогнозата в контекста и ги опиши ясно в "reply".`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: `Контекст:\n${JSON.stringify(context)}\n\nЗаявка на потребителя:\n${prompt}` },
          ],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const raw = (response.text ?? '{}').replace(/^```json\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(raw);

    return NextResponse.json({
      reply: parsed.reply ?? 'Готово.',
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI грешка.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
