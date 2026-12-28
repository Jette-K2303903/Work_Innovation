// Supabase Edge Function : ttae-api (요청 처리)
// 사무실 사이트가 때때 API(글 읽기 · 영수증 · 숫자)를 부를 때 거치는 서버 쪽 길목입니다.
//  - 때때 API 키(ak_...)는 Supabase 금고(Vault)에만 있고, 이 함수만 꺼내 씁니다. 브라우저로는 끝 4자리만 내려갑니다.
//  - 화면은 직원 로그인 토큰(Authorization: Bearer)으로 이 함수를 부릅니다. 이 함수가 로그인 역할을 Supabase 에 직접 확인합니다.
//  - 키 저장 · 스위치 · 연결 확인은 사무실 로그인만, 기능 호출은 직원(사무실 · 현장)만 됩니다. 게스트(보기 전용)는 안 됩니다.
//  - 사진 · 글 · 읽은 결과는 저장하지 않고 그대로 넘겨 줍니다.
//  - 설정 표와 키 함수 : supabase/ttae_api.sql
//
// 주소 (모두 POST)
//   /ttae-api/status          직원      → { features, key_set, ... }  사무실이면 key_tail · key_set_at · last_test 도
//   /ttae-api/admin/save      사무실    { key?, clear_key?, features?: {text, receipt, digit} } → status
//   /ttae-api/admin/test      사무실    켠 기능마다 때때에 키 확인 (읽기 횟수 안 씀) → status + 결과
//   /ttae-api/text/summary    직원      JSON { text }                   → 때때 /api/text/summary (요약 줄 lines · 안내 note · model)
//   /ttae-api/text/pick       직원      JSON { text, count }            → 때때 /api/text/pick 답 그대로
//   /ttae-api/text/check      직원      JSON { text, source }           → 때때 /api/text/check
//   /ttae-api/receipt/read    직원      사진 그대로(image/jpeg 등)      → 때때 /api/receipt/read
//   /ttae-api/digit/read      직원      사진 그대로 또는 폼             → 때때 /api/digit/read
// 실패는 늘 { error, message } (message 는 화면에 그대로 보여도 되는 한국어)

// 이 파일은 요청 처리만 담음 (시험에서 가짜 Supabase · 가짜 때때로 돌림). 서버 시작은 index.ts
// deno-lint-ignore no-explicit-any
type SB = any;
type Fetch = typeof fetch;
let sb: SB, ttae: Fetch;

export const ALLOWED = [   // 호출을 허용할 사이트 (kakao 함수와 같은 목록)
  "https://online-office.jette-miryang.workers.dev",   // 사무실 사이트 (Cloudflare)
  "https://work-innovation.onrender.com",              // 보조 사무실 사이트 (Render)
  "http://localhost",
];
// 때때가 이 함수를 알아볼 이름 (때때 관리 화면 '실제로 쓰는 곳'에 보임)
export const APP_NAME = "온라인오피스 서버 (Supabase ttae-api)";
export const FEATURES = ["text", "receipt", "digit"] as const;
type Feature = typeof FEATURES[number];
// 화면이 부를 수 있는 길만 (아무 주소나 넘기지 않음)
export const ROUTES: Record<string, { feature: Feature; path: string; kind: "json" | "raw"; ms: number; max: number }> = {
  "text/summary": { feature: "text",    path: "/api/text/summary", kind: "json", ms: 100000, max: 64 * 1024 },   // 때때가 95초까지 기다림
  "text/pick":    { feature: "text",    path: "/api/text/pick",    kind: "json", ms: 95000, max: 64 * 1024 },
  "text/check":   { feature: "text",    path: "/api/text/check",   kind: "json", ms: 95000, max: 64 * 1024 },
  "receipt/read": { feature: "receipt", path: "/api/receipt/read", kind: "raw",  ms: 75000, max: 8 * 1024 * 1024 },
  "digit/read":   { feature: "digit",   path: "/api/digit/read",   kind: "raw",  ms: 60000, max: 8 * 1024 * 1024 },
};
const TEST_PATH: Record<Feature, string> = { text: "/api/text/pick", receipt: "/api/receipt/read", digit: "/api/digit/read" };
export const KEY_RE = /^ak_[A-Za-z0-9_-]{16,128}$/;
const MSG: Record<string, string> = {
  login_required: "홈페이지에 다시 로그인해 주세요.",
  staff_only: "직원 로그인으로만 쓸 수 있어요.",
  office_only: "사무실 로그인으로만 바꿀 수 있어요.",
  feature_off: "관리자 설정 › API 관리에서 이 기능이 꺼져 있어요.",
  no_key: "관리자 설정 › API 관리에 때때 API 키가 아직 없어요.",
  bad_key: "키는 ak_ 로 시작하는 때때 API 키여야 해요.",
  not_found: "없는 주소예요.",
  too_large: "보낸 내용이 너무 커요.",
  network: "때때에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.",
  engine_timeout: "때때가 너무 오래 걸렸어요.",
  setup: "API 관리 설정 표가 아직 없어요. 관리자에게 알려 주세요.",
  server: "처리하지 못했어요. 잠시 뒤 다시 해 주세요.",
};

export function cors(origin: string) {
  const ok = ALLOWED.some((a) => origin === a || origin.startsWith(a + ":"));
  return {
    "Access-Control-Allow-Origin": ok ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
}
const out = (origin: string, body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra } });
const fail = (origin: string, code: string, status: number, message?: string) => out(origin, { error: code, message: message ?? MSG[code] ?? MSG.server }, status);

// 로그인 토큰 → 역할 (Supabase 인증 서버가 직접 확인한 것만 믿음)
async function roleOf(req: Request): Promise<string | null> {
  const m = /^Bearer\s+(\S+)$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const { data, error } = await sb.auth.getUser(m[1]);
  if (error || !data?.user) return null;
  return String((data.user.app_metadata as Record<string, unknown> | undefined)?.role ?? "");
}

type Row = { base_url: string; features: Record<string, boolean>; key_tail: string | null; key_set_at: string | null; key_set_by: string | null; last_test: unknown };
async function settings(): Promise<Row> {
  const { data, error } = await sb.from("ttae_api_settings").select("base_url, features, key_tail, key_set_at, key_set_by, last_test").eq("id", 1).maybeSingle();
  if (error || !data) throw Object.assign(new Error("setup"), { code: "setup" });
  return data as Row;
}
export function cleanFeatures(v: unknown, prev: Record<string, boolean> = {}) {
  const o: Record<string, boolean> = {};
  for (const f of FEATURES) o[f] = v && typeof v === "object" && f in (v as Record<string, unknown>) ? (v as Record<string, unknown>)[f] === true : prev[f] === true;
  return o;
}
function view(s: Row, office: boolean) {
  const base = { features: cleanFeatures(s.features), key_set: !!s.key_tail };
  return office ? { ...base, key_tail: s.key_tail, key_set_at: s.key_set_at, last_test: s.last_test ?? null, app_name: APP_NAME } : base;
}
async function keyOf(): Promise<string> {
  const { data, error } = await sb.rpc("ttae_api_key_get");
  if (error) throw Object.assign(new Error("setup"), { code: "setup" });
  return String(data ?? "");
}
const ttaeHeaders = (key: string, extra: Record<string, string> = {}) => ({ "X-Api-Key": key, "X-App-Name": encodeURIComponent(APP_NAME), ...extra });
const baseOf = (s: Row) => String(s.base_url || "https://ttaettae-brain.jette-miryang.workers.dev").replace(/\/+$/, "");

// 연결 확인 : 켠 기능의 주소를 GET 으로 두드림. 키가 맞으면 문지기를 지나 405(POST 로 부르세요)가 옴 → 읽기 횟수는 쓰지 않음
export function judge(status: number, body: { error?: string; message?: string } | null) {
  if (status === 404 || status === 405 || (body && (body.error === "use_post" || body.error === "wrong_method"))) return { ok: true, status };
  return { ok: false, status, error: body?.error ?? "http_" + status, message: body?.message ?? (status === 0 ? MSG.network : "때때 응답 " + status) };
}
async function testAll(s: Row, key: string) {
  const res: Record<string, unknown> = {};
  for (const f of FEATURES) {
    if (!cleanFeatures(s.features)[f]) { res[f] = { ok: null }; continue; }
    try {
      const r = await ttae(baseOf(s) + TEST_PATH[f], { method: "GET", headers: ttaeHeaders(key), signal: AbortSignal.timeout(15000) });
      const b = await r.json().catch(() => null);
      res[f] = judge(r.status, b);
    } catch (_) { res[f] = judge(0, null); }
  }
  return { at: new Date().toISOString(), results: res };
}

async function readBody(req: Request, max: number): Promise<ArrayBuffer | null> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > max) return null;
  const b = await req.arrayBuffer();
  return b.byteLength > max ? null : b;
}

export function makeHandler(client: SB, fetchImpl: Fetch = fetch) {
  sb = client; ttae = fetchImpl;
  return handle;
}

async function handle(req: Request): Promise<Response> {
  const origin = req.headers.get("origin") ?? "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return fail(origin, "use_post", 405, "POST 로 불러 주세요.");
  const route = new URL(req.url).pathname.replace(/^.*?\/ttae-api\/?/, "").replace(/\/+$/, "");
  try {
    const role = await roleOf(req);
    if (role === null) return fail(origin, "login_required", 401);
    const staff = role === "office" || role === "field", office = role === "office";
    if (!staff) return fail(origin, "staff_only", 403);

    if (route === "status") return out(origin, view(await settings(), office));

    if (route === "admin/save" || route === "admin/test") {
      if (!office) return fail(origin, "office_only", 403);
      const s = await settings();
      if (route === "admin/test") {
        const key = await keyOf();
        if (!key) return fail(origin, "no_key", 409);
        const t = await testAll(s, key);
        await sb.from("ttae_api_settings").update({ last_test: t }).eq("id", 1);
        return out(origin, { ...view({ ...s, last_test: t }, true), test: t });
      }
      const b = await req.json().catch(() => ({})) as { key?: unknown; clear_key?: unknown; features?: unknown };
      if (typeof b.key === "string" && b.key.trim()) {
        const k = b.key.trim();
        if (!KEY_RE.test(k)) return fail(origin, "bad_key", 400);
        const { error } = await sb.rpc("ttae_api_key_put", { p_key: k, p_who: role });
        if (error) return fail(origin, "setup", 500);
      } else if (b.clear_key === true) {
        const { error } = await sb.rpc("ttae_api_key_clear");
        if (error) return fail(origin, "setup", 500);
      }
      if (b.features !== undefined) {
        const { error } = await sb.from("ttae_api_settings").update({ features: cleanFeatures(b.features, cleanFeatures(s.features)), updated_at: new Date().toISOString() }).eq("id", 1);
        if (error) return fail(origin, "setup", 500);
      }
      return out(origin, view(await settings(), true));
    }

    const r = ROUTES[route];
    if (!r) return fail(origin, "not_found", 404);
    const s = await settings();
    if (!cleanFeatures(s.features)[r.feature]) return fail(origin, "feature_off", 403);
    const key = await keyOf();
    if (!key) return fail(origin, "no_key", 409);
    const body = await readBody(req, r.max);
    if (!body) return fail(origin, "too_large", 413);
    const type = req.headers.get("content-type") ?? (r.kind === "json" ? "application/json" : "application/octet-stream");
    let up: Response;
    try {
      up = await ttae(baseOf(s) + r.path, { method: "POST", headers: ttaeHeaders(key, { "Content-Type": type }), body, signal: AbortSignal.timeout(r.ms) });
    } catch (e) {
      return (e as Error)?.name === "TimeoutError" ? fail(origin, "engine_timeout", 504) : fail(origin, "network", 502);
    }
    const text = await up.text();
    let j: unknown = null; try { j = JSON.parse(text); } catch (_) { /* 때때가 JSON 이 아닌 답 (노트북 꺼짐 등) */ }
    if (j === null) return fail(origin, up.ok ? "server" : "network", up.ok ? 502 : 503, up.ok ? undefined : "때때가 지금 답하지 않아요. 잠시 뒤 다시 해 주세요.");
    const extra: Record<string, string> = {};
    const ra = up.headers.get("retry-after"); if (ra) extra["Retry-After"] = ra;
    return out(origin, j, up.status, extra);
  } catch (e) {
    const code = (e as { code?: string })?.code === "setup" ? "setup" : "server";
    console.error("[ttae-api]", code, (e as Error)?.name);
    return fail(origin, code, code === "setup" ? 503 : 500);
  }
}
