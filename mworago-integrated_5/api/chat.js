
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method Not Allowed"
    });
  }

  const apiKey = process.env.CLOVASTUDIO_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "CLOVA API 키가 설정되지 않았습니다."
    });
  }

  try {
    const { messages } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "메시지를 입력해 주세요."
      });
    }

    const response = await fetch(
      "https://clovastudio.stream.ntruss.com/v1/openai/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: "HCX-005",
          messages: [
            {
              role: "system",
              content: "안녕?"
            },
            ...messages
          ],
          max_tokens: 500,
          temperature: 0.7
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("CLOVA API Error:", data);

      return res.status(response.status).json({
        error: "CLOVA API 요청에 실패했습니다."
      });
    }

    const reply =
      data.choices?.[0]?.message?.content;

    if (!reply) {
      return res.status(502).json({
        error: "AI 답변을 받지 못했습니다."
      });
    }

    return res.status(200).json({ reply });

  } catch (error) {
    console.error("Server Error:", error);

    return res.status(500).json({
      error: "서버 오류가 발생했습니다."
    });
  }
}
