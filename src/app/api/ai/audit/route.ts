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

    const { summary } = await req.json();
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Направи кратък, конкретен и прагматичен финансов одит на български (без клишета) на база следните семейни данни в EUR.
Фокусирай се върху:
1. Главните аномалии (къде разходът е скочил или спаднал спрямо средното/миналата година).
2. Реалния процент на спестявания + инвестиции.
3. 2-3 конкретни действия с точни суми в EUR.

Данни:
${JSON.stringify(summary)}`,
            },
          ],
        },
      ],
      config: { temperature: 0.3 },
    });

    return NextResponse.json({ audit: response.text ?? 'Няма генериран анализ.' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Грешка при AI одит.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
