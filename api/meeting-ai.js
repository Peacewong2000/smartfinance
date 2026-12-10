module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: '請使用 POST 請求' });
  }

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'MISSING_API_KEY',
      message: '伺服器尚未設定 DEEPSEEK_API_KEY 環境變數'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { prompt, context } = body;

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'EMPTY_PROMPT', message: '請輸入理財會議假設情境' });
    }

    const systemPrompt = `你是一個香港家庭理財會議的 AI 助手，精通廣東話與繁體中文。
用戶會輸入一個「如果……」的家庭收支假設情境（例如：「如果每日食飯用少10蚊」、「如果阿爸唔食煙」、「如果媽媽返兼職每月多賺2000，同埋水電煤省15%」）。
請根據提供的家庭成員名單（members）與現有開支細項（expenseItems），輸出嚴格的 JSON 格式調整指令（不要輸出任何 Markdown 標記或額外文字）：

JSON 格式要求：
{
  "summary": "一句話總結你套用了什麼調整",
  "advice": "1-2句給這家人的務實理財會議點評（繁體中文）",
  "itemAdjustments": [
    {
      "itemKey": "必須完全符合 context.expenseItems 裡的 key",
      "newMonthlyAmount": 0,
      "reason": "調整原因"
    }
  ],
  "customItems": [
    {
      "label": "項目名稱（例如：每日食飯節省 / 戒煙節省）",
      "memberId": "對應成員 id，如無指定則填 family_shared",
      "type": "expense_save | expense_add | income_add | income_reduce",
      "amount": 10,
      "unit": "daily | weekly | monthly"
    }
  ],
  "memberIncomeDeltas": [
    {
      "memberId": "必須完全符合 context.members 裡的 id",
      "deltaMonthly": 2000,
      "reason": "調整原因"
    }
  ],
  "rentDelta": 0,
  "govAllowanceDelta": 0
}

規則：
1. 若用戶提到戒除或減少某項開支（如「阿爸唔食煙」），先在 context.expenseItems 中尋找匹配的細項（比對成員與項目名稱/分類）；如果有找到，放入 itemAdjustments 並把 newMonthlyAmount 設為新金額（戒除設為 0），不要重複放入 customItems。
2. 如果 context.expenseItems 沒有該細項，或者用戶說的是「每日食飯用少10蚊」這類習慣性加減，可放入 customItems（unit 設為 "daily" / "weekly" / "monthly"，amount 為正數，type 標示 "expense_save" 或 "expense_add"）。
3. 若用戶提到「每日」金額，在 customItems 中 unit 設為 "daily"，amount 填每日金額（前端會自動 ×30 折算月計）。
4. 若用戶提到成員加薪/兼職/減薪，放入 memberIncomeDeltas，deltaMonthly 可為正或負。
5. 若用戶提到租金變動，設定 rentDelta（正數為加租，負數為減租）。`;

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: JSON.stringify({
              userPrompt: prompt.trim(),
              context: context || {}
            })
          }
        ]
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({
        error: 'DEEPSEEK_API_ERROR',
        message: 'DeepSeek API 回應異常',
        detail: errText.slice(0, 300)
      });
    }

    const data = await response.json();
    const rawContent = data?.choices?.[0]?.message?.content || '{}';
    const parsed = JSON.parse(rawContent);

    return res.status(200).json({
      source: 'deepseek',
      result: parsed
    });
  } catch (err) {
    console.error('meeting-ai error:', err);
    return res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: err.message || '伺服器內部錯誤'
    });
  }
};
