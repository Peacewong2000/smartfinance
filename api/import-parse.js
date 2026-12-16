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
    const { text, sourceHint, defaultDate } = body;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'EMPTY_TEXT', message: '請提供通知文字或截圖辨識文字' });
    }

    const todayStr = defaultDate || new Date().toISOString().split('T')[0];
    const systemPrompt = `你是一個香港家庭記帳助手，專門從「八達通 (Octopus)、PayMe、微信支付 (WeChat Pay HK)、銀行轉數快 (FPS) 推送通知、SMS、電郵或 App 截圖 OCR 文字」中提取交易紀錄。

請從輸入文字中提取所有有效交易（支援單筆或多筆），輸出嚴格的 JSON 格式（不要輸出任何 Markdown 標記或額外文字）：
{
  "items": [
    {
      "date": "YYYY-MM-DD（若文字無明確年份，使用今天年份；若無日期，使用 defaultDate）",
      "itemName": "簡潔商戶或交易說明（繁體中文，最多20字）",
      "amount": 50.5,
      "kind": "expense | income | transfer",
      "categoryId": "rent | food | housing | transport | kids | shopping | medical | entertainment | other",
      "platform": "octopus | payme | wechat | fps | other"
    }
  ]
}

判斷規則：
1. amount 必須為正數（移除 HK$、$、-、+、逗號）。忽略餘額（Balance/餘額）數字，只取交易金額。
2. kind 判斷：
   - 付款、扣款、消費、搭車、增值（如無明確收入來源）、轉出、Paid、Spent、Payment → "expense"
   - 收款、入數、轉入、退稅、津貼、現金回贈、Received、Refund → 若像外部收入或退款設為 "income"；若明顯為「家人之間轉數／夾錢還款」可設為 "transfer"（不確定時，一般收款設 "income" 讓用戶在前端確認）。
3. categoryId 對應（僅用於 expense，income/transfer 可填 "other"）：
   - 港鐵/MTR/九巴/城巴/小巴/的士/電車/Tunnel/隧道/油站 → "transport"
   - 餐廳/茶餐廳/咖啡/Starbucks/麥當勞/大家樂/美心/百佳/惠康/街市/外賣/Deliveroo/Foodpanda/Keeta → "food"
   - 中電/港燈/煤氣/水費/寬頻/電話費/管理費 → "housing"
   - 租金/租屋 → "rent"
   - 學校/補習/書局/玩具/嬰兒用品 → "kids"
   - 診所/醫院/藥房/萬寧/屈臣氏醫療 → "medical"
   - 戲院/Netflix/Spotify/旅行/遊戲 → "entertainment"
   - 網購/HKTVmall/淘寶/服飾/百貨 → "shopping"
   - 其他 → "other"
4. 過濾掉 OCR 雜訊（如電量百分比、時間 12:34、頁面標題、廣告字眼），只保留真實金額交易。`;

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: JSON.stringify({
              defaultDate: todayStr,
              sourceHint: sourceHint || 'auto',
              rawText: text.slice(0, 8000)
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
      items: Array.isArray(parsed.items) ? parsed.items : []
    });
  } catch (err) {
    console.error('import-parse error:', err);
    return res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: err.message || '伺服器內部錯誤'
    });
  }
};
