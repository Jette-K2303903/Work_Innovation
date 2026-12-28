// ttae-api 요청 처리 점검 (가짜 Supabase · 가짜 때때). 실행: deno test supabase/functions/ttae-api/handler.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { cleanFeatures, judge, KEY_RE, makeHandler, ROUTES } from "./handler.ts";

const KEY = "ak_" + "0123456789abcdef".repeat(3);
function world() {
  const w = {
    row: { base_url: "https://brain.test", features: { text: true, receipt: false, digit: false }, key_tail: null as string | null, key_set_at: null as string | null, key_set_by: null as string | null, last_test: null as unknown },
    vault: "" as string, up: [] as { url: string; init: RequestInit }[], upReply: { status: 200, body: { picked: [{ no: 1, text: "가" }], total: 3 } as unknown, retry: "" },
  };
  const roles: Record<string, string> = { office: "office", field: "field", guest: "guest" };
  const sb = {
    auth: { getUser: (t: string) => Promise.resolve(roles[t] ? { data: { user: { id: "u", app_metadata: { role: roles[t] } } }, error: null } : { data: { user: null }, error: { message: "bad" } }) },
    from: (_t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { ...w.row }, error: null }) }) }),
      update: (v: Record<string, unknown>) => ({ eq: () => { Object.assign(w.row, v); return Promise.resolve({ error: null }); } }),
    }),
    rpc: (name: string, a?: { p_key: string; p_who: string }) => {
      if (name === "ttae_api_key_get") return Promise.resolve({ data: w.vault || null, error: null });
      if (name === "ttae_api_key_put") { w.vault = a!.p_key; w.row.key_tail = a!.p_key.slice(-4); w.row.key_set_at = "now"; w.row.key_set_by = a!.p_who; return Promise.resolve({ error: null }); }
      if (name === "ttae_api_key_clear") { w.vault = ""; w.row.key_tail = null; return Promise.resolve({ error: null }); }
      return Promise.resolve({ error: { message: "no" } });
    },
  };
  const fake = (url: string | URL | Request, init?: RequestInit) => {
    w.up.push({ url: String(url), init: init ?? {} });
    if (init?.method === "GET") return Promise.resolve(new Response(JSON.stringify({ error: "use_post", message: "POST" }), { status: 405 }));
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (w.upReply.retry) h["Retry-After"] = w.upReply.retry;
    return Promise.resolve(new Response(JSON.stringify(w.upReply.body), { status: w.upReply.status, headers: h }));
  };
  return { w, h: makeHandler(sb, fake as typeof fetch) };
}
const req = (route: string, who: string | null, body?: BodyInit | Record<string, unknown>, extra: Record<string, string> = {}) =>
  new Request("https://x.supabase.co/functions/v1/ttae-api/" + route, {
    method: "POST",
    headers: { Origin: "https://online-office.jette-miryang.workers.dev", ...(who ? { Authorization: "Bearer " + who } : {}), ...extra },
    body: (body instanceof Uint8Array || typeof body === "string" ? body : JSON.stringify(body ?? {})) as BodyInit,
  });

Deno.test("로그인 없음 · 게스트 · 모르는 토큰은 막음", async () => {
  const { h } = world();
  assertEquals((await h(req("status", null))).status, 401);
  assertEquals((await h(req("status", "nobody"))).status, 401);
  const g = await h(req("status", "guest"));
  assertEquals(g.status, 403); assertEquals((await g.json()).error, "staff_only");
});

Deno.test("CORS: 허용한 사이트만 그 주소로, OPTIONS 는 바로", async () => {
  const { h } = world();
  const o = await h(new Request("https://x/functions/v1/ttae-api/status", { method: "OPTIONS", headers: { Origin: "https://work-innovation.onrender.com" } }));
  assertEquals(o.headers.get("access-control-allow-origin"), "https://work-innovation.onrender.com");
  const bad = await h(new Request("https://x/functions/v1/ttae-api/status", { method: "OPTIONS", headers: { Origin: "https://evil.test" } }));
  assertEquals(bad.headers.get("access-control-allow-origin"), "https://online-office.jette-miryang.workers.dev");
});

Deno.test("status: 현장은 키 끝자리를 못 보고, 사무실은 봄 · 키 값은 어디에도 없음", async () => {
  const { w, h } = world();
  w.vault = KEY; w.row.key_tail = "cdef";
  const f = await (await h(req("status", "field"))).json();
  assertEquals(f, { features: { text: true, receipt: false, digit: false }, key_set: true });
  const o = await (await h(req("status", "office"))).text();
  assert(o.includes('"key_tail":"cdef"') && !o.includes(KEY));
});

Deno.test("admin/save: 사무실만, 형식 검사, 저장 뒤 끝 4자리만 돌려줌", async () => {
  const { w, h } = world();
  assertEquals((await h(req("admin/save", "field", { key: KEY }))).status, 403);
  assertEquals((await h(req("admin/save", "office", { key: "sk_123" }))).status, 400);
  const r = await h(req("admin/save", "office", { key: KEY, features: { receipt: true, text: "yes", other: true } }));
  const t = await r.text();
  assertEquals(r.status, 200);
  assert(!t.includes(KEY));
  assertEquals(w.vault, KEY); assertEquals(w.row.key_set_by, "office");
  assertEquals(w.row.features, { text: false, receipt: true, digit: false });   // true 만 켜짐, 모르는 기능 버림
  await h(req("admin/save", "office", { clear_key: true }));
  assertEquals(w.vault, "");
});

Deno.test("기능 호출: 스위치 꺼짐 · 키 없음 · 모르는 주소", async () => {
  const { w, h } = world();
  assertEquals((await (await h(req("text/pick", "field", { text: "가" }))).json()).error, "no_key");
  w.vault = KEY;
  assertEquals((await (await h(req("receipt/read", "field", new Uint8Array([1, 2]), { "Content-Type": "image/jpeg" }))).json()).error, "feature_off");
  assertEquals((await h(req("damage/read", "office"))).status, 404);
  assertEquals(w.up.length, 0);
});

Deno.test("기능 호출: 키는 서버에서만 붙고 답은 그대로, 429 Retry-After 전달", async () => {
  const { w, h } = world();
  w.vault = KEY;
  const r = await h(req("text/pick", "field", { text: "가. 나. 다.", count: 1 }));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).total, 3);
  const u = w.up[0], hd = u.init.headers as Record<string, string>;
  assertEquals(u.url, "https://brain.test/api/text/pick");
  assertEquals(hd["X-Api-Key"], KEY);
  assert(!("Origin" in hd) && !("Authorization" in hd));
  assertEquals(decodeURIComponent(hd["X-App-Name"]), "온라인오피스 서버 (Supabase ttae-api)");
  w.upReply = { status: 429, body: { error: "daily_limit", message: "오늘 다 씀", limit: 500, retry_after: 60 }, retry: "60" };
  const l = await h(req("text/pick", "office", { text: "가" }));
  assertEquals(l.status, 429); assertEquals(l.headers.get("retry-after"), "60"); assertEquals((await l.json()).error, "daily_limit");
});

Deno.test("요약: text/summary 를 때때 /api/text/summary 로 그대로 넘김", async () => {
  const { w, h } = world();
  w.vault = KEY;
  w.upReply = { status: 200, body: { version: 1, model: "sub", lines: [{ no: 1, text: "가" }], note: "서브 모델", summary: "가\n서브 모델" }, retry: "" };
  const r = await h(req("text/summary", "field", { text: "가. 나. 다." }));
  assertEquals(r.status, 200);
  const j = await r.json();
  assertEquals(j.model, "sub"); assertEquals(j.lines.length, 1);
  assertEquals(w.up[0].url, "https://brain.test/api/text/summary");
  const sent = w.up[0].init.body as unknown; assertEquals(JSON.parse(typeof sent === "string" ? sent : new TextDecoder().decode(sent as ArrayBuffer)).text, "가. 나. 다.");
  assertEquals(ROUTES["text/summary"].feature, "text");
});

Deno.test("사진: 그대로 넘기고 8MB 넘으면 막음", async () => {
  const { w, h } = world();
  w.vault = KEY; w.row.features.receipt = true;
  w.upReply = { status: 200, body: { fields: {} }, retry: "" };
  const r = await h(req("receipt/read", "field", new Uint8Array([9, 8, 7]), { "Content-Type": "image/jpeg" }));
  assertEquals(r.status, 200);
  assertEquals((w.up[0].init.headers as Record<string, string>)["Content-Type"], "image/jpeg");
  assertEquals(new Uint8Array(w.up[0].init.body as ArrayBuffer), new Uint8Array([9, 8, 7]));
  const big = await h(req("receipt/read", "field", new Uint8Array(8 * 1024 * 1024 + 1), { "Content-Type": "image/jpeg" }));
  assertEquals(big.status, 413);
});

Deno.test("연결 확인: 켠 기능만 GET, 405 면 연결됨, 결과 저장", async () => {
  const { w, h } = world();
  assertEquals((await h(req("admin/test", "office"))).status, 409);
  w.vault = KEY; w.row.features = { text: true, receipt: true, digit: false };
  const j = await (await h(req("admin/test", "office"))).json();
  assertEquals(w.up.map((u) => u.init.method + " " + u.url), ["GET https://brain.test/api/text/pick", "GET https://brain.test/api/receipt/read"]);
  assertEquals(j.test.results.text.ok, true); assertEquals(j.test.results.digit.ok, null);
  assert(w.row.last_test);
  assertEquals((await h(req("admin/test", "field"))).status, 403);
});

Deno.test("작은 도우미", () => {
  assert(KEY_RE.test(KEY) && !KEY_RE.test("ak_short") && !KEY_RE.test("bk_" + "a".repeat(30)));
  assertEquals(cleanFeatures({ text: true }, { digit: true }), { text: true, receipt: false, digit: true });
  assertEquals(judge(401, { error: "invalid_key", message: "x" }).ok, false);
  assertEquals(judge(0, null).ok, false);
});
