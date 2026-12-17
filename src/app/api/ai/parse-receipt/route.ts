import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'РќРµРѕС‚РѕСЂРёР·РёСЂР°РЅ РґРѕСЃС‚СЉРї.' }, { status: 401 });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Р›РёРїСЃРІР° GEMINI_API_KEY РІ .env.local.' }, { status: 500 });
    }

    const { text, imageBase64, mimeType, categories, accounts, tags, historyHints } = await req.json();
    if (!text && !imageBase64) {
      return NextResponse.json({ error: 'РџРѕРґР°Р№ С‚РµРєСЃС‚ РёР»Рё СЃРЅРёРјРєР° РЅР° РєР°СЃРѕРІР° Р±РµР»РµР¶РєР°.' }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `РўРё СЃРё РёРЅС‚РµР»РёРіРµРЅС‚РµРЅ РїР°СЂСЃРµСЂ РЅР° СЂР°Р·С…РѕРґРё Рё РєР°СЃРѕРІРё Р±РµР»РµР¶РєРё Р·Р° СЃРµРјРµР№РЅРѕ Р±СЋРґР¶РµС‚РЅРѕ РїСЂРёР»РѕР¶РµРЅРёРµ РІ EUR.
РђРєРѕ Р±РµР»РµР¶РєР°С‚Р° РёР»Рё С‚РµРєСЃС‚СЉС‚ Рµ РІ Р»РµРІР° (Р»РІ / BGN), РїСЂРµРІР°Р»СѓС‚РёСЂР°Р№ СЃСѓРјРёС‚Рµ РІ EUR РїРѕ С„РёРєСЃРёСЂР°РЅРёСЏ РєСѓСЂСЃ 1 EUR = 1.95583 BGN (Р·Р°РєСЂСЉРіР»Рё РґРѕ 2 Р·РЅР°РєР°).
РђРєРѕ РєР°СЃРѕРІР°С‚Р° Р±РµР»РµР¶РєР° РёР»Рё С‚РµРєСЃС‚СЉС‚ СЃСЉРґСЉСЂР¶Р° Р°СЂС‚РёРєСѓР»Рё РѕС‚ Р РђР—Р›РР§РќР РєР°С‚РµРіРѕСЂРёРё (РЅР°РїСЂ. С…СЂР°РЅР° + РїР°РјРїРµСЂСЃРё Р·Р° РґРµС†Р° + РїСЂРµРїР°СЂР°С‚Рё Р·Р° РґРѕРјР°), РіСЂСѓРїРёСЂР°Р№ РіРё РїРѕ РєР°С‚РµРіРѕСЂРёРё РІ РјР°СЃРёРІР° "splits" (Auto-Split)! РђРєРѕ РІСЃРёС‡РєРѕ Рµ РІ 1 РєР°С‚РµРіРѕСЂРёСЏ, "splits" РґР° Рµ РїСЂР°Р·РµРЅ РјР°СЃРёРІ [].

РР·РїРѕР»Р·РІР°Р№ РЎРђРњРћ СЃСЉС‰РµСЃС‚РІСѓРІР°С‰РёС‚Рµ ID-С‚Р° РѕС‚ РїРѕРґР°РґРµРЅРёС‚Рµ СЃРїРёСЃСЉС†Рё (categories, accounts, tags) Рё СЃРµ СѓС‡Рё РѕС‚ historyHints (РјРёРЅР°Р»Р° РєР°С‚РµРіРѕСЂРёР·Р°С†РёСЏ РЅР° РїРѕС‚СЂРµР±РёС‚РµР»СЏ).

Р’СЉСЂРЅРё РЎРђРњРћ РІР°Р»РёРґРµРЅ JSON:
{
  "type": "expense" | "income",
  "total_eur": 48.50,
  "merchant_or_note": "Lidl",
  "account_id": "UUID РёР»Рё null",
  "category_id": "UUID РёР»Рё null (РЅР°Р№-РїРѕРґС…РѕРґСЏС‰Р°С‚Р° РєР°С‚РµРіРѕСЂРёСЏ/РїРѕРґРєР°С‚РµРіРѕСЂРёСЏ РїСЂРё 1 РєР°С‚РµРіРѕСЂРёСЏ)",
  "tag_ids": ["UUID"],
  "occurred_at": "YYYY-MM-DDTHH:MM РёР»Рё null (СЃР°РјРѕ Р°РєРѕ РёР·СЂРёС‡РЅРѕ СЃРµ РІРёР¶РґР° РґР°С‚Р° РЅР° Р±РµР»РµР¶РєР°С‚Р°/С‚РµРєСЃС‚Р°)",
  "splits": [
    { "category_id": "UUID", "amount_eur": 30.00, "note": "РҐСЂР°РЅР°" },
    { "category_id": "UUID", "amount_eur": 18.50, "note": "РџР°РјРїРµСЂСЃРё" }
  ],
  "confidence_note": "РљСЂР°С‚РєРѕ РѕР±СЏСЃРЅРµРЅРёРµ РЅР° Р±СЉР»РіР°СЂСЃРєРё (РЅР°РїСЂ. 'Р Р°Р·РїРѕР·РЅР°С‚Р° Р±РµР»РµР¶РєР° РѕС‚ DM, СЂР°Р·РґРµР»РµРЅР° РІ 2 РєР°С‚РµРіРѕСЂРёРё')."
}`;

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
      {
        text: `РќР°Р»РёС‡РЅРё РєР°С‚РµРіРѕСЂРёРё: ${JSON.stringify(categories)}
РќР°Р»РёС‡РЅРё СЃРјРµС‚РєРё: ${JSON.stringify(accounts)}
РќР°Р»РёС‡РЅРё С‚Р°РіРѕРІРµ: ${JSON.stringify(tags)}
РџСЂРёРјРµСЂРё РѕС‚ РёСЃС‚РѕСЂРёСЏС‚Р° РЅР° РїРѕС‚СЂРµР±РёС‚РµР»СЏ (Smart Categorization): ${JSON.stringify(historyHints ?? [])}
${text ? `\nР’СЉРІРµРґРµРЅ С‚РµРєСЃС‚: "${text}"` : '\nРђРЅР°Р»РёР·РёСЂР°Р№ РїСЂРёРєР°С‡РµРЅРёСЏ С„Р°Р№Р» (РєР°СЃРѕРІР° Р±РµР»РµР¶РєР°).'}`,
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
      model: 'gemini-3.5-flash-lite',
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
    const msg = err instanceof Error ? err.message : 'Р“СЂРµС€РєР° РїСЂРё AI СЂР°Р·РїРѕР·РЅР°РІР°РЅРµ.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
