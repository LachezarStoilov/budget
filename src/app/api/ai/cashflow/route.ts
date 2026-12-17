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

    const { prompt, context } = await req.json();
    if (!prompt || typeof prompt !== 'string') {
      return NextResponse.json({ error: 'РџСЂР°Р·РµРЅ РїСЂРѕРјРїС‚.' }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `РўРё СЃРё Р»РёС‡РµРЅ С„РёРЅР°РЅСЃРѕРІ Cash Flow Р°СЃРёСЃС‚РµРЅС‚ Р·Р° Р±СЉР»РіР°СЂСЃРєРѕ СЃРµРјРµР№СЃС‚РІРѕ (РІР°Р»СѓС‚Р°: EUR).
Р”РЅРµС€РЅР° РґР°С‚Р°: ${context?.today ?? new Date().toISOString().slice(0, 10)}.
РўРµРєСѓС‰ РјРµСЃРµС†: ${context?.currentYm ?? ''}.

РџРѕР»СѓС‡Р°РІР°С€ СЂРµР°Р»РЅРёСЏ РєРѕРЅС‚РµРєСЃС‚ РЅР° СЃРµРјРµР№СЃС‚РІРѕС‚Рѕ (РЅР°Р»РёС‡РЅРѕСЃС‚Рё, РєР°С‚РµРіРѕСЂРёРё, СЃРјРµС‚РєРё, РїСЂР°РІРёР»Р°, РїСЂРѕРµРєС‚Рё Рё С‚РµРєСѓС‰Р° РїСЂРѕРіРЅРѕР·Р°).
Р’СЉСЂРЅРё РЎРђРњРћ РІР°Р»РёРґРµРЅ JSON РѕР±РµРєС‚ СЃСЉСЃ СЃР»РµРґРЅР°С‚Р° СЃС‚СЂСѓРєС‚СѓСЂР°:
{
  "reply": "РљСЂР°С‚СЉРє, РєРѕРЅРєСЂРµС‚РµРЅ Рё РїРѕР»РµР·РµРЅ РѕС‚РіРѕРІРѕСЂ РЅР° Р±СЉР»РіР°СЂСЃРєРё (2-5 РёР·СЂРµС‡РµРЅРёСЏ).",
  "actions": [
    // РџРѕ РёР·Р±РѕСЂ (РїСЂР°Р·РµРЅ РјР°СЃРёРІ [], Р°РєРѕ РїРѕС‚СЂРµР±РёС‚РµР»СЏС‚ СЃР°РјРѕ РїРёС‚Р° Р·Р° Р°РЅР°Р»РёР· РёР»Рё СЃРјРµС‚РєР°):
    // 1) Р•РґРЅРѕРєСЂР°С‚РЅРѕ РїР»Р°РЅРёСЂР°РЅРѕ РїРµСЂРѕ РІ Cash Flow:
    { "kind": "add_plan", "title": "РљР°СЃРєРѕ Peugeot", "type": "expense", "amount_eur": 600, "year_month": "2027-06", "category_id": "UUID РёР»Рё null" },
    // 2) РџРѕРІС‚Р°СЂСЏС‰Рѕ СЃРµ РїСЂР°РІРёР»Рѕ / РєСЂРµРґРёС‚ / Р·Р°РїР»Р°С‚Р°:
    { "kind": "add_rule", "name": "Р—Р°РїР»Р°С‚Р° Р РµРЅРё", "type": "income", "amount_eur": 1800, "day_of_month": 20, "already_passed_this_month": true, "total_installments": null, "paid_installments": 0, "end_date": null, "category_id": "UUID РёР»Рё null", "account_id": "UUID РёР»Рё null" },
    // 3) РџСЂРѕРјСЏРЅР° РЅР° РјРµСЃРµС‡РЅР°С‚Р° СЃРёРјСѓР»Р°С†РёСЏ Р·Р° РїСЂРѕРјРµРЅР»РёРІРё СЂР°Р·С…РѕРґРё:
    { "kind": "set_variable_budget", "amount_eur": 2200 },
    // 4) РЎСЉР·РґР°РІР°РЅРµ РЅР° РїСЂРѕРµРєС‚ СЃ Р±СЋРґР¶РµС‚ Рё РїР°РґРµР¶ РІ Cash Flow:
    { "kind": "create_project", "name": "Р“СЉСЂС†РёСЏ2027", "budget_eur": 2500, "cashflow_month": "2027-07", "tag_type": "trip" }
  ]
}

РџСЂР°РІРёР»Р°:
- РР·РїРѕР»Р·РІР°Р№ СЃР°РјРѕ РІР°Р»РёРґРЅРё category_id Рё account_id РѕС‚ РїРѕРґР°РґРµРЅРёСЏ РєРѕРЅС‚РµРєСЃС‚ (РёР»Рё null).
- РџСЂРё add_rule: Р°РєРѕ РїРѕС‚СЂРµР±РёС‚РµР»СЏС‚ РєР°Р·РІР°, С‡Рµ РїР»Р°С‰Р°РЅРµС‚Рѕ/Р·Р°РїР»Р°С‚Р°С‚Р° РІРµС‡Рµ Рµ РјРёРЅР°Р»Рѕ С‚РѕР·Рё РјРµСЃРµС† (РёР»Рё РїР°РґРµР¶СЉС‚ Рµ РјРёРЅР°Р» Рё Р·РІСѓС‡Рё РєР°С‚Рѕ РІРµС‡Рµ РїРѕР»СѓС‡РµРЅРѕ), СЃР»РѕР¶Рё "already_passed_this_month": true.
- РђРєРѕ РїРѕС‚СЂРµР±РёС‚РµР»СЏС‚ РёСЃРєР° РґР° "СЃРјРµС‚РЅРµ" РёР»Рё "Р°РЅР°Р»РёР·РёСЂР°", РЅР°РїСЂР°РІРё С‚РѕС‡РЅРё РёР·С‡РёСЃР»РµРЅРёСЏ РІСЉСЂС…Сѓ РґР°РЅРЅРёС‚Рµ РѕС‚ РїСЂРѕРіРЅРѕР·Р°С‚Р° РІ РєРѕРЅС‚РµРєСЃС‚Р° Рё РіРё РѕРїРёС€Рё СЏСЃРЅРѕ РІ "reply".`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            { text: `РљРѕРЅС‚РµРєСЃС‚:\n${JSON.stringify(context)}\n\nР—Р°СЏРІРєР° РЅР° РїРѕС‚СЂРµР±РёС‚РµР»СЏ:\n${prompt}` },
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
      reply: parsed.reply ?? 'Р“РѕС‚РѕРІРѕ.',
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI РіСЂРµС€РєР°.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
