// 말씀 동행 · 큐티: 오늘 「매일성경 순」 본문 위치와 AI 해설을 주는 서버 기능
//
//   GET  /api/qt?date=YYYY-MM-DD          → 본문 위치 (없으면 성서유니온에서 읽어 와 저장). JSON
//   GET  /api/qt?date=YYYY-MM-DD&gen=1    → 해설이 없으면 지금 만든다. 만드는 동안 글자를 흘려보내고(연결 유지) 끝나면 저장
//   POST /api/qt {date, ref, code}        → 관리자가 본문 위치를 직접 넣기 (우리끼리 코드 필요). 해설은 다시 만든다
//
// 본문 위치는 jo_qt/{날짜} 에 저장해서 조원 모두가 같은 본문과 같은 해설을 본다.
// 해설은 하루에 한 번만 만든다 (누가 처음 볼 때, 또는 새벽 자동 실행이 미리).
// 필요한 환경 변수: ANTHROPIC_API_KEY, GROUP_CODE, MODEL(선택)
import { parseRef, valid, refLabel, fetchSU, fsGet, fsSet, kstDate } from "../../qt-lib.mjs";

const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || "");
// 해설은 어제·오늘·내일 것만 만든다 (아무 날짜나 넣어서 크레딧을 쓰지 못하게)
const genAllowed = d => d >= kstDate(-1) && d <= kstDate(1);
const pub = doc => ({ date: doc.date, ref: doc.ref, b: doc.b, c1: doc.c1, v1: doc.v1, c2: doc.c2, v2: doc.v2, source: doc.source, notes: doc.notes || null });

async function ensureRef(date) {
  let doc = await fsGet("jo_qt/" + date);
  if (doc && doc.ref && valid(doc)) return doc;
  const r = await fetchSU(date);
  doc = { date, ref: refLabel(r), ...r, source: "auto", at: Date.now(), notes: null, genAt: 0 };
  await fsSet("jo_qt/" + date, doc);
  return doc;
}

const SYSTEM = `너는 "말씀 동행" 조원들의 큐티(말씀 묵상)를 돕는 해설자야. 주어진 본문(개역한글)으로 오늘 묵상을 돕는 짧은 해설을 쓴다.

## 기준
- 웨스트민스터 신앙고백을 기준으로 하는 개혁주의(합동) 신학 안에서 해석한다. 성경을 하나님의 무오한 말씀으로 존중한다.
- 문법적·역사적으로 먼저 읽고, 본문이 그리스도와 구원 역사 안에서 어떤 자리에 있는지 본다. 성경으로 성경을 해석한다.
- 본문에 없는 것을 지어내지 않는다. 확실하지 않은 배경은 "~로 보여요"처럼 추정임을 밝힌다.
- 다른 책이나 다른 단체의 해설을 인용하거나 흉내 내지 않는다. 네 말로 쓴다.
- 말투는 따뜻한 해요체. 청년·직장인이 휴대폰으로 읽기 좋게 짧은 문장으로.

## 형식 (JSON 하나만 출력. 앞뒤에 다른 글자 없이)
{"summary":"본문 전체를 한두 문장으로 (하나님이 누구신지, 무엇을 하시는지가 드러나게)",
 "flow":[{"range":"1-5절","head":"그 단락을 붙잡는 짧은 제목 (본문 표현을 살려서)","text":"그 단락이 말하는 것과 배경을 2~4문장"}],
 "questions":["오늘 내 삶에 비추어 볼 묵상 질문 3개. 구체적이고 짧게"],
 "prayer":"본문의 말로 드리는 3~4문장 기도. '예수님의 이름으로 기도합니다. 아멘.'으로 끝낸다"}
- flow는 본문 길이에 맞춰 2~4개 단락. range는 절 범위(장이 바뀌면 "44:21-28"처럼).
- 원어 설명, 교리 조항 번호, 각주는 넣지 않는다.`;

function versesText(doc, book) {
  const out = [];
  for (let c = doc.c1; c <= doc.c2; c++) {
    const vs = book[c - 1] || [];
    const a = c === doc.c1 ? doc.v1 : 1, z = c === doc.c2 ? doc.v2 : vs.length;
    for (let v = a; v <= z; v++) out.push(`${c}:${v} ${vs[v - 1]}`);
  }
  return out.join("\n");
}

function cleanNotes(raw) {
  const i = raw.indexOf("{"), j = raw.lastIndexOf("}");
  if (i < 0 || j <= i) return null;
  let n; try { n = JSON.parse(raw.slice(i, j + 1)); } catch { return null; }
  const s = (x, max) => typeof x === "string" ? x.trim().slice(0, max) : "";
  const notes = {
    summary: s(n.summary, 400),
    flow: (Array.isArray(n.flow) ? n.flow : []).slice(0, 5).map(f => ({ range: s(f && f.range, 20), head: s(f && f.head, 60), text: s(f && f.text, 600) })).filter(f => f.head && f.text),
    questions: (Array.isArray(n.questions) ? n.questions : []).slice(0, 4).map(q => s(q, 200)).filter(Boolean),
    prayer: s(n.prayer, 600)
  };
  return notes.summary && notes.flow.length && notes.questions.length && notes.prayer ? notes : null;
}

async function generate(req, doc) {
  const origin = new URL(req.url).origin;
  const bres = await fetch(`${origin}/bible/${doc.b}.json`);
  if (!bres.ok) throw new Error("본문 파일을 읽지 못함 " + bres.status);
  const text = versesText(doc, await bres.json());
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.MODEL || "claude-sonnet-5-5",
      thinking: { type: "between_tools" },
      output_config: { effort: "medium" },
      max_tokens: 3000,
      stream: true,
      system: SYSTEM,
      messages: [{ role: "user", content: `[오늘 본문] ${doc.ref} (개역한글)\n${text}` }]
    })
  });
  if (!res.ok || !res.body) {
    let msg = `AI 서버 오류 (${res.status})`;
    try { const e = await res.json(); if (e && e.error && e.error.message) msg += `: ${e.error.message}`; } catch {}
    throw new Error(msg);
  }
  return res.body;
}

export default async (req) => {
  const url = new URL(req.url);

  // 관리자가 본문 위치 직접 넣기
  if (req.method === "POST") {
    let p; try { p = await req.json(); } catch { return json(400, { error: "요청 형식이 잘못됐어요" }); }
    if (!process.env.GROUP_CODE) return json(500, { error: "서버 설정(우리끼리 코드)이 아직 안 됐어요" });
    if (String(p.code || "").trim() !== process.env.GROUP_CODE) return json(401, { error: "우리끼리 코드가 맞지 않아요" });
    const date = String(p.date || kstDate());
    if (!okDate(date)) return json(400, { error: "날짜가 잘못됐어요" });
    const r = parseRef(p.ref);
    if (!r) return json(400, { error: "본문 위치를 알아보지 못했어요. '이사야 44:1-20'처럼 적어주세요" });
    const doc = { date, ref: refLabel(r), ...r, source: "manual", at: Date.now(), notes: null, genAt: 0 };
    try { await fsSet("jo_qt/" + date, doc); } catch (e) { return json(502, { error: "저장하지 못했어요: " + e.message }); }
    return json(200, { status: "ok", ...pub(doc) });
  }
  if (req.method !== "GET") return json(405, { error: "GET이나 POST만 받아요" });

  const date = url.searchParams.get("date") || kstDate();
  if (!okDate(date)) return json(400, { error: "날짜가 잘못됐어요" });
  let doc;
  try { doc = await ensureRef(date); }
  catch (e) { return json(200, { status: "missing", date, error: e.message }); }

  if (url.searchParams.get("gen") !== "1" || doc.notes) return json(200, { status: "ok", ...pub(doc) });
  if (!genAllowed(date)) return json(200, { status: "ok", ...pub(doc) });
  if (!process.env.ANTHROPIC_API_KEY) return json(500, { error: "서버 설정(API 키)이 아직 안 됐어요" });
  // 다른 사람이 막 만들기 시작했으면 기다리게 한다 (같은 해설을 두 번 만들지 않게)
  if (doc.genAt && Date.now() - doc.genAt < 120000) return json(200, { status: "generating", ...pub(doc) });

  doc.genAt = Date.now();
  try { await fsSet("jo_qt/" + date, doc); } catch (e) { return json(502, { error: "저장하지 못했어요: " + e.message }); }
  let stream;
  try { stream = await generate(req, doc); }
  catch (e) { doc.genAt = 0; await fsSet("jo_qt/" + date, doc).catch(() => {}); return json(502, { error: e.message }); }

  // 만드는 동안 글자를 흘려보내 연결을 유지하고, 다 만들면 저장한다. 마지막 줄: [[SAVED]] 또는 [[FAIL]]
  const enc = new TextEncoder(), dec = new TextDecoder();
  const body = new ReadableStream({
    async start(ctrl) {
      const reader = stream.getReader(); let buf = "", all = "";
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const evt = buf.slice(0, i); buf = buf.slice(i + 2);
            const line = evt.split("\n").find(l => l.startsWith("data:")); if (!line) continue;
            let d; try { d = JSON.parse(line.slice(5)); } catch { continue; }
            if (d.type === "content_block_delta" && d.delta && d.delta.type === "text_delta") { all += d.delta.text; ctrl.enqueue(enc.encode(".")); }
          }
        }
      } catch (_) {}
      const notes = cleanNotes(all);
      if (notes) { doc.notes = notes; doc.genAt = 0; }
      else doc.genAt = 0;
      try { await fsSet("jo_qt/" + date, doc); } catch (_) {}
      ctrl.enqueue(enc.encode(notes ? "\n[[SAVED]]" : "\n[[FAIL]]"));
      ctrl.close();
    }
  });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
};

export const config = { path: "/api/qt" };
