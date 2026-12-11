// Vercel Serverless Function: POST /api/chat
// 화면(index.html)이 보내는 { message, history, profile } 을 받아 CLOVA Studio(하이퍼클로바X)에 전달하고
// { reply } 로 돌려준다. API 키는 서버 환경변수에만 둔다.
//
// 환경변수 (Vercel > Project > Settings > Environment Variables)
//   CLOVASTUDIO_API_KEY  (필수) CLOVA Studio [API 키] 메뉴에서 발급한 테스트/서비스 API 키
//   CLOVASTUDIO_MODEL    (선택) 기본값 HCX-005

const CLOVA_URL = "https://clovastudio.stream.ntruss.com/v1/openai/chat/completions";
const DEFAULT_MODEL = "HCX-005";
const TIMEOUT_MS = 9000;        // Vercel 기본 제한(10초) 안에서 먼저 끊고 안내 메시지를 돌려준다
const MAX_HISTORY = 12;         // 서버로 보낼 최근 대화 개수
const MAX_TEXT = 1000;          // 메시지 1개 최대 글자 수

const SYSTEM_PROMPT = [
  "너는 '뭐라고?' 앱에 사는 다정한 강아지 친구야.",
  "사용자가 친구와 주고받은 말의 뜻이나 말투, 답장 고민을 이야기하면 상대 말의 의도를 차분하게 풀어 주고, 부담 없는 답장 예시를 알려 줘.",
  "반말로 따뜻하게, 2~3문장으로 짧게 답해. 이모지와 마크다운은 쓰지 마.",
  "확실하지 않은 상대의 속마음은 단정하지 말고 가능성으로 말해.",
].join(" ");

const clean = (v) => String(v ?? "").trim().slice(0, MAX_TEXT);

function buildMessages(body) {
  // 호환: 예전 형식 { messages: [...] } 도 받는다
  const raw = Array.isArray(body.history) ? body.history : Array.isArray(body.messages) ? body.messages : [];
  const history = raw
    .filter((m) => m && (m.role === "user" || m.role === "assistant"))
    .map((m) => ({ role: m.role, content: clean(m.content) }))
    .filter((m) => m.content)
    .slice(-MAX_HISTORY);

  const message = clean(body.message);
  const last = history[history.length - 1];
  // 화면은 방금 보낸 말을 history 끝에 이미 넣어 보낸다. 중복되지 않게만 붙인다.
  if (message && !(last && last.role === "user" && last.content === message)) {
    history.push({ role: "user", content: message });
  }
  // 첫 메시지가 assistant 이면 제거 (대화는 user 로 시작)
  while (history.length && history[0].role !== "user") history.shift();
  return history;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const apiKey = process.env.CLOVASTUDIO_API_KEY;
  if (!apiKey) {
    console.error("CLOVASTUDIO_API_KEY is not set");
    return res.status(500).json({ error: "서버에 CLOVASTUDIO_API_KEY 환경변수가 설정되지 않았어요." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== "object") {
    return res.status(400).json({ error: "JSON 본문이 필요해요." });
  }

  const conversation = buildMessages(body);
  if (!conversation.length) {
    return res.status(400).json({ error: "message 가 비어 있어요." });
  }

  const nickname = clean(body.profile?.nickname).slice(0, 20);
  const system = nickname ? `${SYSTEM_PROMPT} 사용자의 별명은 '${nickname}'이야.` : SYSTEM_PROMPT;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(CLOVA_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.CLOVASTUDIO_MODEL || DEFAULT_MODEL,
        messages: [{ role: "system", content: system }, ...conversation],
        max_tokens: 400,
        temperature: 0.7,
        stream: false,
      }),
    });

    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => "")).slice(0, 500);
      console.error("CLOVA Studio error", upstream.status, detail);
      const status = upstream.status === 429 ? 429 : 502;   // 429 는 호출 한도, 401/403 은 키 문제
      return res.status(status).json({ error: `CLOVA Studio 응답 오류 (${upstream.status})` });
    }

    const data = await upstream.json();
    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      console.error("CLOVA Studio empty reply", JSON.stringify(data).slice(0, 500));
      return res.status(502).json({ error: "답변을 생성하지 못했어요." });
    }
    return res.status(200).json({ reply: reply.trim() });
  } catch (error) {
    const timedOut = error?.name === "AbortError";
    console.error("chat handler error", timedOut ? "timeout" : error);
    return res.status(timedOut ? 504 : 500).json({ error: timedOut ? "응답이 너무 늦어요." : "서버 오류가 발생했어요." });
  } finally {
    clearTimeout(timer);
  }
}
