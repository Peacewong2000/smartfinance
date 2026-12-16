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
    const systemPrompt = `你是一個香港家庭記帳助手，專門從「八達通 (Octopus)、PayMe、微信支付 (WeChat Pay HK)、AlipayHK、銀行轉數快 (FPS) 推送通知、SMS、電郵或 App 截圖 OCR 文字」中提取「支出（消費／付款／扣款）」交易紀錄。

請從輸入文字中只提取有效「支出」交易（支援單筆或多筆），輸出嚴格的 JSON 格式（不要輸出任何 Markdown 標記或額外文字）：
{
  "items": [
    {
      "date": "YYYY-MM-DD（支援識別 DD/MM/YYYY、DD/MM、MM月DD日、16 Dec 等格式並轉為 YYYY-MM-DD；若無明確年份，使用今天年份；若無日期，使用 defaultDate）",
      "itemName": "簡潔商戶或交易說明（繁體中文，最多20字）",
      "amount": 50.5,
      "kind": "expense",
      "categoryId": "rent | food | housing | transport | kids | shopping | medical | entertainment | other",
      "platform": "octopus | payme | wechat | alipay | fps | other"
    }
  ]
}

判斷規則：
1. 只提取實際支出（付款、扣款、消費、搭車、轉出、繳費、Paid、Spent、Payment），以及八達通「月結消費分類統計」中的各消費分類（如：交通、吃喝、生活/其他、網上消費）。
2. 完全略過以下項目，不要放入 items：
   - 總計行與餘額：總消費、全部交易、合計、總計、小計、餘額（Balance／餘額）
   - 收入與增值：增值（如八達通「增值 1,500.0」）、收入、收款、入數、轉入、退款、退稅、津貼、現金回贈、Received、Refund、+HK$
   - 金額為 0 或 0.0 的項目（如「網上消費 0.0」）
   - 卡號／帳戶號碼（如 171725531(3)）、百分比數字（如 37%、59%）、時間、電量、OCR 亂碼（如 BDO a ° N § ll ¢）。
3. 若文字包含「資料截至 YYYY-MM-DD」或「YYYY年MM月」，請以此日期（無日則取該月 01 日或 defaultDate）作為該批項目的 date。
4. amount 必須為正數（移除 HK$、$、-、+、逗號）。忽略餘額與百分比數字。
5. categoryId 精準對應：
   - 港鐵/MTR/九巴/城巴/小巴/的士/Uber/電車/Tunnel/隧道/油站/停車場/八達通車費/交通 → "transport"
   - 吃喝/餐廳/茶餐廳/咖啡/Starbucks/麥當勞/大家樂/大快活/美心/譚仔/壽司郎/KFC/百佳/惠康/AEON/DONKI/一田/7-11/OK便利店/街市/外賣/Deliveroo/Foodpanda/Keeta → "food"
   - 中電/港燈/煤氣/水費/寬頻/HKBN/csl/1010/Smarten/電話費/管理費/差餉 → "housing"
   - 租金/租屋 → "rent"
   - 學校/補習/書局/玩具/嬰兒用品 → "kids"
   - 診所/醫院/藥房/萬寧/屈臣氏 → "medical"
   - 戲院/Netflix/Spotify/Disney+/Apple/App Store/旅行/遊戲 → "entertainment"
   - 網上消費/網購/HKTVmall/淘寶/拼多多/Amazon/UNIQLO/服飾/百貨 → "shopping"
   - 生活/其他 → "other"`;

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

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const expenseItems = rawItems
      .filter(it => !it.kind || it.kind === 'expense')
      .map(it => ({ ...it, kind: 'expense' }));

    return res.status(200).json({
      source: 'deepseek',
      items: expenseItems,
      skippedNonExpense: rawItems.length - expenseItems.length
    });
  } catch (err) {
    console.error('import-parse error:', err);
    return res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: err.message || '伺服器內部錯誤'
    });
  }
};
