// Vercel Serverless Function: POST /api/analyze
// 대화 내용을 HyperCLOVA X(HCX-005)로 해석하고 화면이 바로 그릴 수 있는 구조(JSON)로 돌려준다.
// 요청:  { conversation, speaker("heard"|"said"), relation, mood, focus, nickname }
// 응답:  { summary, tags[], highlights[], mine[], possibilities[], replies[] }
//
// 환경변수: CLOVASTUDIO_API_KEY (필수), CLOVASTUDIO_MODEL (선택, 기본 HCX-005)

const CLOVA_URL = "https://clovastudio.stream.ntruss.com/v1/openai/chat/completions";
const DEFAULT_MODEL = "HCX-005";
const TIMEOUT_MS = 26000;
const MAX_CONVERSATION = 2000;

// speaker: "heard"(내가 들은 말 → 해석 + 답장 추천) | "said"(내가 한 말 → 상대에게 어떻게 들릴지 해석, 답장 추천 없음)
const RULES = `반드시 아래 JSON 객체 하나만 출력해. 설명, 마크다운, 코드블록은 절대 쓰지 마.
tone 기준: warm=다정·호감·배려, neutral=담담·중립, cool=거리감·무심·차가움, alert=서운함·불편·긴장.
highlights 와 mine 의 quote 는 반드시 대화 원문에 실제로 있는 글자를 한 글자도 바꾸지 말고 그대로 복사해.`;

const HEARD_PROMPT = `너는 '뭐라고?' 앱의 대화 해석 도우미 강아지야. 사용자는 '내가 들은 말', 즉 상대가 한 말을 가져왔어. 그 말의 뉘앙스를 해석하고 답장을 추천해 줘.
대화에 '상대:'와 '나:' 표시가 있으면 '상대:' 줄이 해석 대상이고 '나:' 줄은 맥락일 뿐이야. 표시가 없으면 전체를 상대가 한 말로 봐.
${RULES}
{
  "summary": "상대 말의 핵심 해석 1~2문장. 반말. 상대 속마음을 단정하지 말고 가능성으로 말해.",
  "tags": [{"label": "뉘앙스 키워드 2~6글자", "tone": "warm | neutral | cool | alert 중 하나"}],
  "highlights": [{"quote": "상대 말에서 그대로 복사한 짧은 구절(2~20자)", "note": "그 구절이 주는 뉘앙스 한 문장"}],
  "possibilities": [{"title": "가능성 제목 15자 이내", "detail": "근거와 함께 1~2문장"}],
  "replies": [{"style": "부드럽게 | 솔직하게 | 가볍게 중 하나", "text": "바로 보낼 수 있는 실제 메신저 말투의 답장 1~2문장"}]
}
개수: tags 3~5개, highlights 1~4개, possibilities 2~3개, replies 정확히 3개(style 서로 다르게).`;

const SAID_PROMPT = `너는 '뭐라고?' 앱의 대화 해석 도우미 강아지야. 사용자는 '내가 한 말'을 가져왔어. 그 말이 상대에게 어떻게 들릴지 상대 입장에서 해석해 줘. 답장 추천은 하지 마.
대화에 '나:'와 '상대:' 표시가 있으면 '나:' 줄이 해석 대상이고 '상대:' 줄은 맥락일 뿐이야. 표시가 없으면 전체를 내가 한 말로 봐.
${RULES}
{
  "summary": "내 말이 상대에게 어떻게 들릴지 핵심 1~2문장. 반말. 상대 속마음을 단정하지 말고 가능성으로 말해.",
  "tags": [{"label": "내 말의 뉘앙스 키워드 2~6글자", "tone": "warm | neutral | cool | alert 중 하나"}],
  "highlights": [{"quote": "내 말에서 그대로 복사한 짧은 구절(2~20자)", "note": "그 구절이 주는 뉘앙스 한 문장"}],
  "mine": [{"quote": "내 말에서 그대로 복사한 구절(2~25자)", "heard": "상대 입장에서 그 말이 이렇게 들릴 수 있다는 설명 1문장", "tone": "warm | neutral | cool | alert 중 하나", "better": "같은 마음을 더 부드럽거나 분명하게 전하는 대안 문장 1문장(필요 없으면 빈 문자열)"}],
  "possibilities": [{"title": "상대가 받아들일 수 있는 방식 15자 이내", "detail": "근거와 함께 1~2문장"}]
}
개수: tags 3~5개, highlights 1~4개, mine 1~3개, possibilities 2~3개.`;

const str = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const TONES = new Set(["warm", "neutral", "cool", "alert"]);
const STYLES = ["부드럽게", "솔직하게", "가볍게"];

// 모델이 코드블록이나 설명을 붙여도 첫 번째 JSON 객체만 꺼낸다
function parseJson(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

export function sanitize(raw, conversation, speaker = "heard") {
  if (!raw || typeof raw !== "object") return null;
  const list = (v) => (Array.isArray(v) ? v : []);

  const tags = list(raw.tags).map((t) => ({
    label: str(t?.label ?? t, 12),
    tone: TONES.has(t?.tone) ? t.tone : "neutral",
  })).filter((t) => t.label).slice(0, 5);

  // 하이라이트는 원문에 실제로 있는 구절만 남긴다 (화면에서 그대로 표시하기 위해)
  const flat = conversation.replace(/\s+/g, " ");
  const seen = new Set();
  const highlights = [];
  for (const h of list(raw.highlights)) {
    const quote = str(h?.quote, 40);
    const note = str(h?.note, 120);
    if (quote.length < 2 || !note || seen.has(quote)) continue;
    if (!conversation.includes(quote) && !flat.includes(quote)) continue;
    seen.add(quote);
    highlights.push({ quote, note });
    if (highlights.length >= 4) break;
  }

  // 내 말 해석: 원문에 있는 구절만 남긴다
  const mine = [];
  const seenMine = new Set();
  for (const m of list(raw.mine)) {
    const quote = str(m?.quote, 50);
    const heard = str(m?.heard, 160);
    if (quote.length < 2 || !heard || seenMine.has(quote)) continue;
    if (!conversation.includes(quote) && !flat.includes(quote)) continue;
    seenMine.add(quote);
    mine.push({ quote, heard, tone: TONES.has(m?.tone) ? m.tone : "neutral", better: str(m?.better, 160) });
    if (mine.length >= 3) break;
  }

  const possibilities = list(raw.possibilities).map((p) => ({
    title: str(p?.title, 30), detail: str(p?.detail, 220),
  })).filter((p) => p.title && p.detail).slice(0, 3);

  const replies = list(raw.replies).map((r, i) => ({
    style: STYLES.includes(r?.style) ? r.style : STYLES[i % 3],
    text: str(r?.text, 200),
  })).filter((r) => r.text).slice(0, 3);

  const summary = str(raw.summary, 260);
  if (!summary && !possibilities.length && !replies.length) return null;
  // 모드에 맞지 않는 항목은 모델이 만들었더라도 버린다 (한 말: 답장 추천 없음 / 들은 말: 내 말 해석 없음)
  return {
    summary, tags, highlights,
    mine: speaker === "said" ? mine : [],
    possibilities,
    replies: speaker === "said" ? [] : replies,
  };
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
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== "object") return res.status(400).json({ error: "JSON 본문이 필요해요." });

  const conversation = String(body.conversation ?? "").replace(/\r/g, "").trim().slice(0, MAX_CONVERSATION);
  if (!conversation) return res.status(400).json({ error: "conversation 이 비어 있어요." });

  const speaker = body.speaker === "said" ? "said" : "heard";
  const userMessage = [
    `해석할 말: ${speaker === "said" ? "내가 한 말" : "내가 들은 말"}`,
    `대화 상대와의 관계: ${str(body.relation, 20) || "모름"}`,
    `${speaker === "said" ? "그 말을 하고 난 뒤 내 마음" : "그 말을 들었을 때 내 마음"}: ${str(body.mood, 20) || "보통"}`,
    `특히 궁금한 초점: ${str(body.focus, 20) || "말의 의도"}`,
    "",
    "[대화 내용]",
    conversation,
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(CLOVA_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.CLOVASTUDIO_MODEL || DEFAULT_MODEL,
        messages: [{ role: "system", content: speaker === "said" ? SAID_PROMPT : HEARD_PROMPT }, { role: "user", content: userMessage }],
        max_tokens: 1500,
        temperature: 0.5,
        stream: false,
      }),
    });
    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => "")).slice(0, 500);
      console.error("CLOVA Studio error", upstream.status, detail);
      return res.status(upstream.status === 429 ? 429 : 502).json({ error: `CLOVA Studio 응답 오류 (${upstream.status})` });
    }
    const data = await upstream.json();
    const content = data?.choices?.[0]?.message?.content;
    const result = sanitize(parseJson(content), conversation, speaker);
    if (!result) {
      console.error("analysis parse failed", String(content).slice(0, 500));
      return res.status(502).json({ error: "해석 결과를 읽지 못했어요." });
    }
    return res.status(200).json(result);
  } catch (error) {
    const timedOut = error?.name === "AbortError";
    console.error("analyze handler error", timedOut ? "timeout" : error);
    return res.status(timedOut ? 504 : 500).json({ error: timedOut ? "응답이 너무 늦어요." : "서버 오류가 발생했어요." });
  } finally {
    clearTimeout(timer);
  }
}
