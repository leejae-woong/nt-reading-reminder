// 시험 2: 페이지가 쓰는 데이터 요청(/Ajax/Bible/BodyMatterDetail)으로 판(QT1 매일성경, QT6 매일성경 순)별 본문 위치를 본다.
// 해설 같은 내용은 저장하지 않고, 어떤 칸이 있는지와 본문 위치만 남긴다.
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
mkdirSync("qt-probe", { recursive: true });
for (const f of ["page1.html", "page2.html"]) try { rmSync("qt-probe/" + f); } catch (_) {}
const day = n => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const out = [];
for (const ty of ["QT1", "QT6"]) for (const n of [0, 1, 2, -1]) {
  const d = day(n);
  try {
    const r = await fetch("https://sum.su.or.kr:8888/Ajax/Bible/BodyMatterDetail", { method: "POST", headers: { "content-type": "application/json; charset=utf-8", "user-agent": "Mozilla/5.0 (malsseum-donghaeng qt probe)" }, body: JSON.stringify({ qt_ty: ty, Base_de: d }) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (_) {}
    const keys = j && typeof j === "object" ? Object.keys(j) : null;
    const pick = j ? Object.fromEntries(Object.entries(j).filter(([k, v]) => /bible|book|chapter|base|qt_ty|date|de$|verse|song/i.test(k) && (typeof v !== "string" || v.length < 80))) : null;
    out.push({ ty, date: d, status: r.status, keys, pick, raw: j ? undefined : txt.slice(0, 300) });
  } catch (e) { out.push({ ty, date: d, error: String(e && (e.cause || e.message) || e) }); }
}
writeFileSync("qt-probe/result.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.map(o => [o.ty, o.date, o.status, o.pick && (o.pick.Bible_name + " " + o.pick.Bible_chapter)]), null, 1));
