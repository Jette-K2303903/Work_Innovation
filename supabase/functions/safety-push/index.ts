// 안전관리 기사님 휴대폰 알림 보내기 (웹 푸시)
//  - 5분마다 DB 예약 작업(pg_cron)이 부름 → safety_push_collect() 가 보낼 알림 목록을 만들어 줌
//  - 서명 키(VAPID)는 처음 실행 때 여기서 만들어 safety_push_keys 에 저장 (코드·채팅에 키 없음)
//  - 404/410 응답 = 기사님 휴대폰에서 알림이 꺼졌거나 아이콘이 지워짐 → safety_push_done 이 꺼짐 처리
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Item = { qid: number; sid: number; endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string; tag: string };

async function vapid() {
  const get = () => sb.from("safety_push_keys").select("public_key, private_key").eq("id", 1).maybeSingle();
  let { data } = await get();
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    await sb.from("safety_push_keys").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
    ({ data } = await get());
  }
  if (!data) throw new Error("NO_KEYS");
  return data as { public_key: string; private_key: string };
}

Deno.serve(async () => {
  try {
    const k = await vapid();
    webpush.setVapidDetails("https://driver-safety.jette-miryang.workers.dev", k.public_key, k.private_key);
    const { data, error } = await sb.rpc("safety_push_collect");
    if (error) throw error;
    const items = (data || []) as Item[];
    const results = [];
    for (const it of items) {
      try {
        const r = await webpush.sendNotification(
          { endpoint: it.endpoint, keys: { p256dh: it.p256dh, auth: it.auth } },
          JSON.stringify({ title: it.title, body: it.body, url: it.url, tag: it.tag }),
          { TTL: 60 * 60 * 12, urgency: "high" },
        );
        results.push({ qid: it.qid, sid: it.sid, ok: true, status: r.statusCode });
      } catch (e) {
        const err = e as { statusCode?: number; message?: string };
        results.push({ qid: it.qid, sid: it.sid, ok: false, status: err.statusCode || 0 });
        console.warn("push fail", err.statusCode, String(err.message || "").slice(0, 200));
      }
    }
    if (results.length) await sb.rpc("safety_push_done", { p_results: results });
    return new Response(JSON.stringify({ ok: true, total: results.length, sent: results.filter((x) => x.ok).length }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, error: String((e as Error).message || e) }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
