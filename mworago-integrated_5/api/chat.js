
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
    const body = req.body || {};

    // 프론트엔드의 두 가지 요청 형식 모두 지원
    let messages = [];

    if (Array.isArray(body.messages)) {
      messages = body.messages;
    } else if (body.message || Array.isArray(body.history)) {
      messages = [
        ...(Array.isArray(body.history) ? body.history : []),
        ...(body.message
          ? [{ role: "user", content: body.message }]
          : [])
      ];
    }

    // 허용된 대화 메시지만 전달
    messages = messages
      .filter(m =>
        m &&
        ["user", "assistant"].includes(m.role) &&
        typeof m.content === "string" &&
        m.content.trim()
      )
      .map(m => ({
        role: m.role,
        content: m.content.trim()
      }));

    if (messages.length === 0) {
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
              content: `너는 '뭐라고?'라는 대화 해석 서비스의 AI 친구야.

사용자의 이야기를 따뜻하고 자연스러운 한국어로 들어줘.
상대방의 의도를 무조건 단정하지 말고 여러 가능성을 설명해 줘.
사용자의 감정을 존중하고 현실적인 답장이나 대화 방법도 제안해 줘.
과도하게 긴 답변보다는 핵심을 이해하기 쉽게 전달해 줘.
친구와 대화하듯 자연스럽게 답해 줘.
사용자가 단순히 인사하면 짧고 자연스럽게 인사해 줘.`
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

      return res.status(502).json({
        error: "CLOVA API 요청 실패",
        detail: data
      });
    }

    const reply = data.choices?.[0]?.message?.content;

    if (!reply) {
      console.error("Invalid CLOVA response:", data);

      return res.status(502).json({
        error: "AI 답변을 받지 못했습니다."
      });
    }

    return res.status(200).json({
      reply: reply.trim()
    });

  } catch (error) {
    console.error("Chat Server Error:", error);

    return res.status(500).json({
      error: "서버 오류가 발생했습니다."
    });
  }
}
