// Supabase Edge Function : ttae-api
// 사무실 사이트가 때때 API(글 읽기 · 영수증 · 숫자)를 부를 때 거치는 서버 쪽 길목. 설명은 handler.ts 맨 위
// 배포 : supabase functions deploy ttae-api --no-verify-jwt   (로그인 확인은 handler.ts 가 직접 함)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { makeHandler } from "./handler.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
Deno.serve(makeHandler(sb));
