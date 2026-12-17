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

    const { summary } = await req.json();
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `РќР°РїСЂР°РІРё РєСЂР°С‚СЉРє, РєРѕРЅРєСЂРµС‚РµРЅ Рё РїСЂР°РіРјР°С‚РёС‡РµРЅ С„РёРЅР°РЅСЃРѕРІ РѕРґРёС‚ РЅР° Р±СЉР»РіР°СЂСЃРєРё (Р±РµР· РєР»РёС€РµС‚Р°) РЅР° Р±Р°Р·Р° СЃР»РµРґРЅРёС‚Рµ СЃРµРјРµР№РЅРё РґР°РЅРЅРё РІ EUR.
Р¤РѕРєСѓСЃРёСЂР°Р№ СЃРµ РІСЉСЂС…Сѓ:
1. Р“Р»Р°РІРЅРёС‚Рµ Р°РЅРѕРјР°Р»РёРё (РєСЉРґРµ СЂР°Р·С…РѕРґСЉС‚ Рµ СЃРєРѕС‡РёР» РёР»Рё СЃРїР°РґРЅР°Р» СЃРїСЂСЏРјРѕ СЃСЂРµРґРЅРѕС‚Рѕ/РјРёРЅР°Р»Р°С‚Р° РіРѕРґРёРЅР°).
2. Р РµР°Р»РЅРёСЏ РїСЂРѕС†РµРЅС‚ РЅР° СЃРїРµСЃС‚СЏРІР°РЅРёСЏ + РёРЅРІРµСЃС‚РёС†РёРё.
3. 2-3 РєРѕРЅРєСЂРµС‚РЅРё РґРµР№СЃС‚РІРёСЏ СЃ С‚РѕС‡РЅРё СЃСѓРјРё РІ EUR.

Р”Р°РЅРЅРё:
${JSON.stringify(summary)}`,
            },
          ],
        },
      ],
      config: { temperature: 0.3 },
    });

    return NextResponse.json({ audit: response.text ?? 'РќСЏРјР° РіРµРЅРµСЂРёСЂР°РЅ Р°РЅР°Р»РёР·.' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Р“СЂРµС€РєР° РїСЂРё AI РѕРґРёС‚.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
