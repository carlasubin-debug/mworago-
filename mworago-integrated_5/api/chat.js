export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const { messages } = await req.body;

    // 네이버 CLOVA Studio OpenAI 호환 엔드포인트 호출
    const response = await fetch("https://ntruss.com", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.CLOVASTUDIO_API_KEY}`,
      },
      body: JSON.stringify({
        model: "HCX-005", // CLOVA Studio에서 사용 중인 모델명 확인 후 입력 (예: HCX-005, HCX-DASH-002)
        messages: [
          { role: "system", content: "안녕? 뭐라고?" },
          ...messages,
        ],
        max_tokens: 500,
        temperature: 0.7,
      }),
    });

    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content || "답변을 생성하지 못했어요.";

    return res.status(200).json({ reply });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
