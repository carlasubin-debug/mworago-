// Vercel Serverless Function: POST /api/ocr
// 대화 캡처 이미지에서 글자를 읽어 온다. HCX-005 비전 모델(Chat Completions v3)을 사용한다.
// 요청:  { image: "data:image/jpeg;base64,...." }   (화면에서 긴 변 2000px 이하 JPEG 로 줄여서 보냄)
// 응답:  { text }
//
// 환경변수: CLOVASTUDIO_API_KEY (필수)

import { randomUUID } from "node:crypto";

const CLOVA_URL = "https://clovastudio.stream.ntruss.com/v3/chat-completions/HCX-005";
const TIMEOUT_MS = 26000;
const MAX_BASE64 = 4_000_000;   // Vercel 요청 본문 제한(4.5MB) 안쪽

const SYSTEM_PROMPT = "너는 메신저 대화 캡처에서 글자를 정확히 옮겨 적는 도우미야. 설명이나 해석은 하지 않고 글자만 출력해.";
const USER_PROMPT = [
  "이 이미지는 메신저 대화 캡처야. 보이는 대화를 위에서 아래 순서대로 그대로 옮겨 적어줘.",
  "- 말풍선 하나를 한 줄로 적고, 줄이 길어도 한 줄로 이어 적어.",
  "- 오른쪽 말풍선은 '나: ', 왼쪽 말풍선은 '상대: ' 를 앞에 붙여. 구분이 어렵다면 붙이지 마.",
  "- 상태바, 시간, 읽음 표시, 배터리, 날짜 구분선은 제외해.",
  "- 글자를 고치거나 요약하지 말고, 이모티콘은 그대로 둬.",
  "- 글자가 하나도 없으면 '글자 없음' 이라고만 답해.",
].join("\n");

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
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body?.image ?? ""));
  if (!m) return res.status(400).json({ error: "JPG, PNG, WEBP 이미지만 보낼 수 있어요." });
  if (m[2].length > MAX_BASE64) return res.status(413).json({ error: "이미지가 너무 커요." });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(CLOVA_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-NCP-CLOVASTUDIO-REQUEST-ID": randomUUID(),
      },
      body: JSON.stringify({
        messages: [
          { role: "system", content: [{ type: "text", text: SYSTEM_PROMPT }] },
          {
            role: "user",
            content: [
              { type: "image_url", dataUri: { data: m[2] } },
              { type: "text", text: USER_PROMPT },
            ],
          },
        ],
        maxTokens: 1500,
        temperature: 0.1,
        topP: 0.8,
        repetitionPenalty: 1.05,
      }),
    });
    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => "")).slice(0, 500);
      console.error("CLOVA Studio vision error", upstream.status, detail);
      return res.status(upstream.status === 429 ? 429 : 502).json({ error: `CLOVA Studio 응답 오류 (${upstream.status})` });
    }
    const data = await upstream.json();
    const text = String(data?.result?.message?.content ?? "").replace(/\r/g, "").trim();
    if (!text || text === "글자 없음") {
      return res.status(422).json({ error: "이미지에서 글자를 찾지 못했어요." });
    }
    return res.status(200).json({ text: text.slice(0, 3000) });
  } catch (error) {
    const timedOut = error?.name === "AbortError";
    console.error("ocr handler error", timedOut ? "timeout" : error);
    return res.status(timedOut ? 504 : 500).json({ error: timedOut ? "응답이 너무 늦어요." : "서버 오류가 발생했어요." });
  } finally {
    clearTimeout(timer);
  }
}
