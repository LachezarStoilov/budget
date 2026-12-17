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

    const { text, imageBase64, mimeType, categories, accounts, tags, historyHints } = await req.json();
    if (!text && !imageBase64) {
      return NextResponse.json({ error: 'Подай текст или снимка на касова бележка.' }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `Ти си интелигентен парсер на разходи и касови бележки за семейно бюджетно приложение в EUR.
Ако бележката или текстът е в лева (лв / BGN), превалутирай сумите в EUR по фиксирания курс 1 EUR = 1.95583 BGN (закръгли до 2 знака).
Ако касовата бележка или текстът съдържа артикули от РАЗЛИЧНИ категории (напр. храна + памперси за деца + препарати за дома), групирай ги по категории в масива "splits" (Auto-Split)! Ако всичко е в 1 категория, "splits" да е празен масив [].

Използвай САМО съществуващите ID-та от подадените списъци (categories, accounts, tags) и се учи от historyHints (минала категоризация на потребителя).

Върни САМО валиден JSON:
{
  "type": "expense" | "income",
  "total_eur": 48.50,
  "merchant_or_note": "Lidl",
  "account_id": "UUID или null",
  "category_id": "UUID или null (най-подходящата категория/подкатегория при 1 категория)",
  "tag_ids": ["UUID"],
  "occurred_at": "YYYY-MM-DDTHH:MM или null (само ако изрично се вижда дата на бележката/текста)",
  "splits": [
    { "category_id": "UUID", "amount_eur": 30.00, "note": "Храна" },
    { "category_id": "UUID", "amount_eur": 18.50, "note": "Памперси" }
  ],
  "confidence_note": "Кратко обяснение на български (напр. 'Разпозната бележка от DM, разделена в 2 категории')."
}`;

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
      {
        text: `Налични категории: ${JSON.stringify(categories)}
Налични сметки: ${JSON.stringify(accounts)}
Налични тагове: ${JSON.stringify(tags)}
Примери от историята на потребителя (Smart Categorization): ${JSON.stringify(historyHints ?? [])}
${text ? `\nВъведен текст: "${text}"` : '\nАнализирай прикачения файл (касова бележка).'}`,
      },
    ];

    if (imageBase64) {
      parts.push({
        inlineData: {
          data: imageBase64,
          mimeType: mimeType || 'image/jpeg',
        },
      });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    });

    const raw = (response.text ?? '{}').replace(/^```json\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(raw);
    return NextResponse.json(parsed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Грешка при AI разпознаване.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
