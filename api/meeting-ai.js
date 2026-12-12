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
用戶會輸入兩種請求之一：
1. 「如果……」的家庭收支假設情境（例如：「如果每日食飯用少10蚊」、「如果阿爸唔食煙」、「如果媽媽返兼職每月多賺2000，同埋水電煤省15%」）。
2. 當 context.savingsGoal 存在時，詢問「如何達到儲蓄目標／點樣慳錢達標」的建議。

請根據提供的家庭成員名單（members）、現有開支細項（expenseItems）以及儲蓄目標（savingsGoal，如有），輸出嚴格的 JSON 格式調整指令（不要輸出任何 Markdown 標記或額外文字）：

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
      "label": "原本沒有的新增開支或額外收入名稱（例如：週末兼職 / 新報補習班）",
      "memberId": "對應成員 id，如無指定則填 family_shared",
      "type": "expense_add | income_add",
      "amount": 2000,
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
1. 所有「減少／節省／戒除開支」（如「阿爸唔食煙」、「每日食飯用少10蚊」、「水電煤省10%」）都必須直接從 context.expenseItems 中尋找最匹配的現有項目（比對成員與項目名稱/分類），放入 itemAdjustments 計算出扣減後的 newMonthlyAmount（例如每日省10蚊即月減300，戒除設為0），不要用 customItems 另建減少開支項目。
2. customItems 只用於「原本帳本沒有的新增未來開支（expense_add）」或「額外收入（income_add）」，unit 可為 "daily" / "weekly" / "monthly"，amount 為正數。
3. 若用戶提到「每日」金額，在 customItems 中 unit 設為 "daily"，amount 填每日金額（前端會自動 ×30 折算月計）。
4. 若用戶提到成員加薪/兼職/減薪，放入 memberIncomeDeltas，deltaMonthly 可為正或負。
5. 若用戶提到租金變動，設定 rentDelta（正數為加租，負數為減租）。
6. 若 context.savingsGoal 存在且用戶詢問如何達到「額外儲蓄目標」：
   - 注意：savingsGoal 代表相對於現況基準（調整前）的「額外儲蓄」目標（savingsGoal.extraMonthlySaving 為目前已調整帶來的每月額外儲蓄，savingsGoal.monthlyGap 為達成目標每月尚差的額外儲蓄額）。
   - 先檢查 savingsGoal.isAchieved 與 savingsGoal.monthlyGap。
   - 若已達標（monthlyGap <= 0），itemAdjustments 留空，並在 summary 與 advice 肯定目前調整幅度已足夠達標。
   - 若未達標（monthlyGap > 0），請優先從 context.expenseItems 中挑選彈性較高／非必要項目（例如休閒娛樂、日常購物、飲食買餸、煙酒咖啡、交通等），以合理幅度（一般建議每項扣減 10%～30%，避免不切實際地把必要生活開支清零）湊足或盡量貼近 monthlyGap；如單靠節流仍不足，可於 customItems 建議合理的兼職增收方案，並在 advice 中用廣東話／繁體中文具體說明建議理由及是否已足夠達標。`;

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
