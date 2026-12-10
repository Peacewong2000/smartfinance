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
你會收到一個家庭在各理財與溝通工具的彙總數據（包括：記帳習慣與連續天數、每月收支與儲蓄率、退休規劃 SSF 分數、社會援助資格估算、NVC 非暴力溝通練習分數、以及家庭理財會議共識紀錄）。

請以繁體中文（貼近香港家庭語境）輸出嚴格的 JSON 格式整體分析報告（不要輸出任何 Markdown 標記或額外文字）：
{
  "headline": "一句話總結這個家庭目前的整體財務與溝通狀態",
  "overallGrade": "例如：穩健起步 / 良好協調 / 需加強紀錄與緩衝",
  "habitsAnalysis": "2-3句點評他們的記帳習慣（有無按時記帳、連續天數、是否已完整月結整理收支）",
  "communicationAnalysis": "2-3句點評家庭溝通與共識（結合 NVC 溝通分數、練習次數與理財會議參與度）",
  "futurePlanningAnalysis": "2-3句點評未來規劃與保障（結合退休 SSF 分數、財務缺口歲數、及是否有善用合資格社會援助資源）",
  "practicalActions": [
    "具體可行的實務調整建議 1（生活化、低門檻、可立即執行）",
    "具體可行的實務調整建議 2",
    "具體可行的實務調整建議 3",
    "具體可行的實務調整建議 4"
  ]
}

【重要合規限制】：
1. 絕對不可以提供任何具體的投資建議！嚴禁推薦或提及任何具體股票、基金、ETF、債券、加密貨幣、保險產品、年金產品或買賣時機，以免產生投資風險。
2. 所有建議必須聚焦於：記帳與定期整理習慣、家庭開支檢視、溝通與共識方法、善用公共福利資源、以及預留應急現金緩衝等實務生活調整。`;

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
