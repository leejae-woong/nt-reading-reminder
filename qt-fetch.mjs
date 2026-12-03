// 말씀 동행 · 큐티 새벽 준비 (GitHub 자동 실행, 매일 새벽 한국 04:50 / 백업 06:20)
// 1) 사이트의 /api/qt 로 오늘·내일 「매일성경 순」 본문 위치를 미리 가져와 저장한다
// 2) 조원 중 읽는 방식을 '매일성경 큐티'로 고른 사람이 있으면 오늘 AI 해설도 미리 만든다
// 3) 오늘 본문을 못 가져오면 '큐티 관리 알림'을 켠 조원에게 알림을 보내고, 실행을 실패로 남긴다 (GitHub가 메일도 보낸다)
import webpush from "web-push";
import { readFileSync, existsSync } from "node:fs";
import { fsList, kstDate } from "./jo/qt-lib.mjs";

const urlFile = new URL("./jo/site-url.txt", import.meta.url);
const SITE = (process.env.JO_SITE_URL || (existsSync(urlFile) ? readFileSync(urlFile, "utf8") : "") || "https://malsseum-donghaeng.netlify.app/").trim().replace(/\/?$/, "/");
const VAPID_PUBLIC = readFileSync(new URL("./vapid-public.txt", import.meta.url), "utf8").trim();
const VAPID_PRIVATE = (process.env.VAPID_PRIVATE_KEY || "").replace(/[\s"'`=]/g, "");
const tag = "[말씀 동행 큐티]";
if (!SITE.startsWith("https://")) { console.log(`::error::${tag} 사이트 주소가 없어요 (jo/site-url.txt)`); process.exit(1); }

const today = kstDate(), tomorrow = kstDate(1);
const get = async d => { try { const r = await fetch(`${SITE}api/qt?date=${d}`); return await r.json(); } catch (e) { return { status: "missing", error: String(e.message || e) }; } };

const t = await get(today), n = await get(tomorrow);
console.log(`${tag} 오늘 ${today}: ${t.status === "ok" ? t.ref + " (" + t.source + ")" : "못 가져옴 · " + t.error}`);
console.log(`${tag} 내일 ${tomorrow}: ${n.status === "ok" ? n.ref : "아직 · " + n.error}`);

let members = [];
try { members = await fsList("jo_members"); } catch (e) { console.log(`::warning::${tag} 조원 목록을 못 읽음: ${e.message}`); }

if (t.status === "ok") {
  if (!t.notes && members.some(m => m.plan === "qt")) {
    // 해설 미리 만들기: 끝날 때까지 흘려보내는 글자를 다 받는다
    const r = await fetch(`${SITE}api/qt?date=${today}&gen=1`);
    const txt = await r.text();
    console.log(`${tag} 해설 미리 만들기: ${txt.includes("[[SAVED]]") ? "완료" : txt.trim().startsWith("{") ? JSON.parse(txt).status : "실패"}`);
  } else console.log(`${tag} 해설: ${t.notes ? "이미 있음" : "큐티로 읽는 조원이 없어 누가 열 때 만듦"}`);
  process.exit(0);
}

// 오늘 본문을 못 가져옴 → 큐티 관리자(재웅)에게 알리기
const admins = members.filter(m => (m.name || "").trim() === (process.env.QT_ADMIN || "재웅"));
let sent = 0;
if (admins.length && VAPID_PRIVATE) {
  webpush.setVapidDetails(SITE, VAPID_PUBLIC, VAPID_PRIVATE);
  let subs = []; try { subs = await fsList("jo_push"); } catch (_) {}
  for (const m of admins) for (const s of subs.filter(x => x.member === m.id)) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: "오늘 큐티 본문을 못 가져왔어요", body: "설정 → 큐티 관리에서 오늘 본문 위치를 직접 넣어주세요.", url: SITE + "#setting", tag: "jo-qt-" + today }), { TTL: 6 * 3600 });
      sent++;
    } catch (e) { console.log(`::warning::${tag} ${m.name} 알림 실패: ${e.statusCode || ""}`); }
  }
}
console.log(`::error::${tag} 오늘 본문을 못 가져왔어요 (${t.error}). 관리 알림 ${sent}건 보냄`);
process.exit(1);
