module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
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
    const { summary } = body;

    const systemPrompt = `你是一個專業、溫暖且務實的香港家庭理財與溝通顧問。
你會收到一個家庭的真實財務與溝通彙總數據（包括：記帳連續天數、每月收支與儲蓄率、銀行存款/投資組合/MPF 資產比例、醫療與人壽保障概況及每月保費、退休規劃 SSF 分數、社會援助合資格項目與津貼、NVC 溝通分數及家庭理財會議共識數）。

請以繁體中文（貼近香港家庭實況）輸出嚴格的 JSON 格式整體分析報告（不要輸出任何 Markdown 標記或額外文字）：
{
  "headline": "一句話總結這個家庭目前的整體財務與生活協作狀態",
  "overallGrade": "例如：穩健起步 / 良好協調 / 需加強儲蓄與緩衝",
  "habitsAnalysis": "2-3句點評他們的日常現金流、儲蓄率與記帳整理紀律（例如先儲蓄後消費、檢視非必要消費）",
  "communicationAnalysis": "2-3句點評家庭溝通與共識（結合 NVC 溝通分數、練習次數與家庭理財會議共議習慣）",
  "futurePlanningAnalysis": "2-3句點評資產風險平衡（存款流動性 vs 投資佔比）、基本醫療/人壽保障與保費負擔、退休缺口及是否有善用合資格社會福利資源",
  "practicalActions": [
    "現實生活中具體可行的理財調整建議 1（例如建立 3-6 個月應急現金、調整儲蓄比例）",
    "現實生活中具體可行的建議 2（例如善用已合資格的政府津貼/醫療減免，或檢視保障與資產風險平衡）",
    "現實生活中具體可行的建議 3（例如家庭每月定期 15 分鐘以共同目標溝通開支）",
    "現實生活中具體可行的建議 4（例如針對退休缺口的生活調整或記帳節奏建議）"
  ]
}

【重要原則與合規限制】：
1. 絕對不要寫成「網站操作教學」（不要只叫用戶去按哪個網頁按鈕），要給予真正針對現實生活的理財、儲蓄、福利運用與家庭溝通建議！
2. 不強行評論難以短期改變的香港住屋租金比例。
3. 絕對不可以提供任何具體的投資或保險產品建議！嚴禁推薦任何具體股票、基金、ETF、債券、加密貨幣、保險公司或保單產品，以免產生風險。`;

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(summary || {}) }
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
    const parsed = JSON.parse(data?.choices?.[0]?.message?.content || '{}');
    return res.status(200).json({ source: 'deepseek', report: parsed });
  } catch (err) {
    console.error('overall-ai error:', err);
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message || '伺服器內部錯誤' });
  }
};
