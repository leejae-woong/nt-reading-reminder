// 시험: 성서유니온 '오늘의 말씀' 페이지에서 본문 위치를 찾을 수 있는지 본다. 결과는 qt-probe/ 에 남긴다.
import { writeFileSync, mkdirSync } from "node:fs";
const URLS = ["https://sum.su.or.kr:8888/bible/today", "https://sum.su.or.kr:8888/bible/today?base_date=" + new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)];
mkdirSync("qt-probe", { recursive: true });
const out = [];
for (const u of URLS) {
  try {
    const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (malsseum-donghaeng qt probe)" } });
    const html = await r.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
    const refs = [...text.matchAll(/([가-힣]{1,8})\s*(\d{1,3})\s*[:장]\s*(\d{1,3})\s*절?\s*[-~∼～]\s*(?:(\d{1,3})\s*[:장]\s*)?(\d{1,3})/g)].slice(0, 15).map(m => m[0]);
    out.push({ url: u, status: r.status, type: r.headers.get("content-type"), xfo: r.headers.get("x-frame-options"), csp: r.headers.get("content-security-policy"), bytes: html.length, title: (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1], refs, head: text.slice(0, 1500), scripts: [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]).slice(0, 20), apis: [...html.matchAll(/["'](\/[a-zA-Z0-9_\/.-]*(?:api|json|ajax|today|bible)[a-zA-Z0-9_\/.?=&-]*)["']/g)].map(m => m[1]).slice(0, 30) });
    writeFileSync("qt-probe/page" + out.length + ".html", html);
  } catch (e) { out.push({ url: u, error: String(e && (e.cause || e.message) || e) }); }
}
writeFileSync("qt-probe/result.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.map(o => ({ url: o.url, status: o.status, error: o.error, refs: o.refs })), null, 2));
