-- =====================================================================
-- 공용 로그인(B안) 3단계 : 사무실 전용 자료 잠그기
-- 실행 시점 : PR을 합치고 배포한 뒤, 사무실 · 현장 직원이 모두 한 번씩 다시 로그인한 다음
-- 먼저 할 일 : 1) 1단계 준비 SQL을 한 번 더 실행해 게스트 계정과 is_viewer() 를 만듭니다. (12월 18일 추가분)
--             2) Supabase 대시보드 > Authentication > Sign In / Providers 에서
--                "Allow new users to sign up" 를 끕니다. (모르는 사람이 가입해서 로그인 상태가 되는 것 방지)
-- 하는 일   : 아래 표 · 저장소 · 함수는 '로그인한 직원'만 쓸 수 있게 바꿉니다.
--   읽기는 직원 + 게스트(보기 전용, is_viewer), 저장 · 수정 · 삭제는 직원만(is_staff).
--   비용 · 영수증 · 인수인계 · 이슈시트 · 안전점검 관리(업로드 시간 규칙 포함) · 문자 템플릿 · 매장/제품정보 · 때때 피드백 · 업로드 기록,
--   설정 저장, 배차/주문 올리기 · 지우기, 센터 추가/수정/삭제,
--   영수증 사진(expense-receipts) · 이슈 사진(issue-photos), 안전사진 삭제,
--   비용예산 교체 · 정리(purge) 함수, 안전사진 미업로드로 되돌리기, 기사 활동 기록 · 알림 현황 보기.
--   (함수는 이름을 '..__locked' 로 바꿔 두고, 같은 이름의 확인용 함수가 직원인지 본 뒤 원래 함수를 부릅니다.
--    서버 예약 작업(cron)은 로그인 토큰 없이 돌기 때문에 그대로 통과합니다.)
-- 그대로 열어 두는 것 (로그인 전 화면 · 기사 화면 · 안전점검 화면이 씀) :
--   배차/주문/설정/센터 읽기, 배차 수정(기사 배송 처리), 연락처, 파렛트, 원앤원 재고, 업로드 내역(특이사항),
--   특이사항 사진(incident-photos), 기사 동의 · 위치 · 기록, 서명, 안전사진 올리기, 오류 기록,
--   안전점검 화면의 업로드 기록 · 예외 · 삭제 기록 읽기와 기사용 함수(업로드 · 시간 확인 · 알림 켜기 · 접속 기록).
-- 되돌리기 : shared_login_rollback.sql 의 [3단계 되돌리기]
-- =====================================================================
begin;
-- 다른 작업 중인 표가 잠겨 있으면 기다리지 않고 5초 안에 멈춥니다. (화면이 멈추는 일 방지, 아무것도 바뀌지 않음 → 잠시 뒤 다시 실행)
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter policy "test anon select" on public.cost_budget_rows to authenticated using (public.is_viewer());
alter policy "test anon select" on public.cost_cards to authenticated using (public.is_viewer());
alter policy "test anon insert" on public.cost_cards to authenticated with check (public.is_staff());
alter policy "test anon update" on public.cost_cards to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.cost_cards to authenticated using (public.is_staff());
alter policy "test anon select" on public.expense_receipts to authenticated using (public.is_viewer());
alter policy "test anon insert" on public.expense_receipts to authenticated with check (public.is_staff());
alter policy "test anon update" on public.expense_receipts to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.expense_receipts to authenticated using (public.is_staff());
alter policy "expense_photo_purge_select" on public.expense_photo_purge to authenticated using (public.is_staff());
alter policy "expense_photo_purge_delete" on public.expense_photo_purge to authenticated using (public.is_staff());
-- 물품 구매 관리 (12월 22일 추가, purchase_items.sql)
alter policy "purchase_vendors_select" on public.purchase_vendors to authenticated using (public.is_viewer());
alter policy "purchase_vendors_insert" on public.purchase_vendors to authenticated with check (public.is_staff());
alter policy "purchase_vendors_update" on public.purchase_vendors to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "purchase_vendors_delete" on public.purchase_vendors to authenticated using (public.is_staff());
alter policy "purchase_items_select" on public.purchase_items to authenticated using (public.is_viewer());
alter policy "purchase_items_insert" on public.purchase_items to authenticated with check (public.is_staff());
alter policy "purchase_items_update" on public.purchase_items to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "purchase_items_delete" on public.purchase_items to authenticated using (public.is_staff());
alter policy "purchase_orders_select" on public.purchase_orders to authenticated using (public.is_viewer());
alter policy "purchase_orders_insert" on public.purchase_orders to authenticated with check (public.is_staff());
alter policy "purchase_orders_update" on public.purchase_orders to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "purchase_orders_delete" on public.purchase_orders to authenticated using (public.is_staff());
alter policy "purchase items select" on storage.objects to authenticated using (bucket_id = 'purchase-items' and public.is_viewer());
alter policy "purchase items insert" on storage.objects to authenticated with check (bucket_id = 'purchase-items' and public.is_staff());
alter policy "purchase items delete" on storage.objects to authenticated using (bucket_id = 'purchase-items' and public.is_staff());
alter policy "hoi_select" on public.handover_items to authenticated using (public.is_viewer());
alter policy "hoi_insert" on public.handover_items to authenticated with check (public.is_staff());
alter policy "hoi_update" on public.handover_items to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "hoi_delete" on public.handover_items to authenticated using (public.is_staff());
alter policy "isl_select" on public.issue_sheet_logs to authenticated using (public.is_viewer());
alter policy "isl_insert" on public.issue_sheet_logs to authenticated with check (public.is_staff());
alter policy "ism_select" on public.issue_sheet_messages to authenticated using (public.is_viewer());
alter policy "ism_insert" on public.issue_sheet_messages to authenticated with check (public.is_staff());
alter policy "issue_sheet_photos_select" on public.issue_sheet_photos to authenticated using (public.is_viewer());
alter policy "issue_sheet_photos_insert" on public.issue_sheet_photos to authenticated with check (public.is_staff());
alter policy "issue_sheet_photos_update" on public.issue_sheet_photos to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "isr_select" on public.issue_sheet_reads to authenticated using (public.is_viewer());
alter policy "isr_insert" on public.issue_sheet_reads to authenticated with check (public.is_staff());
alter policy "isr_update" on public.issue_sheet_reads to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "issue_sheet_rows_select" on public.issue_sheet_rows to authenticated using (public.is_viewer());
alter policy "issue_sheet_rows_insert" on public.issue_sheet_rows to authenticated with check (public.is_staff());
alter policy "issue_sheet_rows_update" on public.issue_sheet_rows to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "issue_sheet_rows_delete" on public.issue_sheet_rows to authenticated using (public.is_staff());
alter policy "iti_select" on public.issue_tab_items to authenticated using (public.is_viewer());
alter policy "iti_insert" on public.issue_tab_items to authenticated with check (public.is_staff());
alter policy "iti_update" on public.issue_tab_items to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "iti_delete" on public.issue_tab_items to authenticated using (public.is_staff());
alter policy "ito_select" on public.issue_tab_out to authenticated using (public.is_viewer());
alter policy "ito_insert" on public.issue_tab_out to authenticated with check (public.is_staff());
alter policy "ito_update" on public.issue_tab_out to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "ito_delete" on public.issue_tab_out to authenticated using (public.is_staff());
-- safety_exc_select 는 열어 둠: 기사 안전점검 화면(safety/safety-module.js)이 로그인 없이 자기 예외 기록을 읽음
alter policy "safety_exc_insert" on public.safety_exceptions to authenticated with check (public.is_staff());
alter policy "safety_exc_update" on public.safety_exceptions to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "safety_exc_delete" on public.safety_exceptions to authenticated using (public.is_staff());
alter policy "safety_photo_purge_select" on public.safety_photo_purge to authenticated using (public.is_staff());
alter policy "safety_photo_purge_delete" on public.safety_photo_purge to authenticated using (public.is_staff());
-- "safety select" 는 열어 둠: 기사 안전점검 화면이 로그인 없이 자기 업로드 기록(달성률·달력)을 읽음
alter policy "safety_uploads_update" on public.safety_uploads to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "safety_rules_select" on public.safety_upload_rules to authenticated using (public.is_viewer());
alter policy "safety_rules_insert" on public.safety_upload_rules to authenticated with check (public.is_staff());
alter policy "safety_rules_update" on public.safety_upload_rules to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "safety_rules_delete" on public.safety_upload_rules to authenticated using (public.is_staff());
alter policy "safety_weekly_reports_select" on public.safety_weekly_reports to authenticated using (public.is_viewer());
alter policy "sms_templates_select" on public.sms_templates to authenticated using (public.is_viewer());
alter policy "sms_templates_insert" on public.sms_templates to authenticated with check (public.is_staff());
alter policy "sms_templates_update" on public.sms_templates to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "sms_templates_delete" on public.sms_templates to authenticated using (public.is_staff());
alter policy "store_master_select" on public.store_master to authenticated using (public.is_viewer());
alter policy "store_master_insert" on public.store_master to authenticated with check (public.is_staff());
alter policy "store_master_update" on public.store_master to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "store_master_delete" on public.store_master to authenticated using (public.is_staff());
alter policy "product_master_select" on public.product_master to authenticated using (public.is_viewer());
alter policy "product_master_insert" on public.product_master to authenticated with check (public.is_staff());
alter policy "product_master_update" on public.product_master to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "product_master_delete" on public.product_master to authenticated using (public.is_staff());
alter policy "ttf_select" on public.ttaettae_feedback to authenticated using (public.is_viewer());
alter policy "ttf_insert" on public.ttaettae_feedback to authenticated with check (public.is_staff());
alter policy "ttf_update" on public.ttaettae_feedback to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "ttf_delete" on public.ttaettae_feedback to authenticated using (public.is_staff());
alter policy "test anon select" on public.upload_batches to authenticated using (public.is_viewer());
alter policy "test anon insert" on public.upload_batches to authenticated with check (public.is_staff());
alter policy "test anon delete" on public.upload_batches to authenticated using (public.is_staff());
alter policy "test anon insert" on public.app_settings to authenticated with check (public.is_staff());
alter policy "test anon update" on public.app_settings to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.app_settings to authenticated using (public.is_staff());
alter policy "test anon insert" on public.dispatch_data to authenticated with check (public.is_staff());
alter policy "test anon delete" on public.dispatch_data to authenticated using (public.is_staff());
alter policy "test anon insert" on public.order_data to authenticated with check (public.is_staff());
alter policy "anon delete (upload replace, retention)" on public.order_data to authenticated using (public.is_staff());
alter policy "test anon insert" on public.logistics_centers to authenticated with check (public.is_staff());
alter policy "test anon update" on public.logistics_centers to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.logistics_centers to authenticated using (public.is_staff());
alter policy "expense receipts select" on storage.objects to authenticated using (bucket_id = 'expense-receipts' and public.is_viewer());
alter policy "expense receipts insert" on storage.objects to authenticated with check (bucket_id = 'expense-receipts' and public.is_staff());
alter policy "expense receipts delete" on storage.objects to authenticated using (bucket_id = 'expense-receipts' and public.is_staff());
alter policy "issue_photos_select" on storage.objects to authenticated using (bucket_id = 'issue-photos' and public.is_viewer());
alter policy "issue_photos_insert" on storage.objects to authenticated with check (bucket_id = 'issue-photos' and public.is_staff());
alter policy "safety photos delete" on storage.objects to authenticated using (bucket_id = 'safety-photos' and public.is_staff());
-- 함수 : 직원만(쓰기) · 직원+게스트(보기)
alter function public.purge_expense_receipts() rename to purge_expense_receipts__locked;
revoke all on function public.purge_expense_receipts__locked() from public, anon, authenticated;
create function public.purge_expense_receipts() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_staff() then
    raise exception '로그인한 직원만 쓸 수 있어요' using errcode = '42501';
  end if;
  return public.purge_expense_receipts__locked();
end $$;
revoke all on function public.purge_expense_receipts() from public, anon;
grant execute on function public.purge_expense_receipts() to authenticated, service_role;

alter function public.purge_issue_sheet_history(integer) rename to purge_issue_sheet_history__locked;
revoke all on function public.purge_issue_sheet_history__locked(integer) from public, anon, authenticated;
create function public.purge_issue_sheet_history(keep_days integer default 60) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_staff() then
    raise exception '로그인한 직원만 쓸 수 있어요' using errcode = '42501';
  end if;
  return public.purge_issue_sheet_history__locked(keep_days);
end $$;
revoke all on function public.purge_issue_sheet_history(integer) from public, anon;
grant execute on function public.purge_issue_sheet_history(integer) to authenticated, service_role;

alter function public.replace_cost_budget(jsonb) rename to replace_cost_budget__locked;
revoke all on function public.replace_cost_budget__locked(jsonb) from public, anon, authenticated;
create function public.replace_cost_budget(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_staff() then
    raise exception '로그인한 직원만 쓸 수 있어요' using errcode = '42501';
  end if;
  return public.replace_cost_budget__locked(p_rows);
end $$;
revoke all on function public.replace_cost_budget(jsonb) from public, anon;
grant execute on function public.replace_cost_budget(jsonb) to authenticated, service_role;

alter function public.safety_purge_photos(integer) rename to safety_purge_photos__locked;
revoke all on function public.safety_purge_photos__locked(integer) from public, anon, authenticated;
create function public.safety_purge_photos(keep_days integer default null) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_staff() then
    raise exception '로그인한 직원만 쓸 수 있어요' using errcode = '42501';
  end if;
  return public.safety_purge_photos__locked(keep_days);
end $$;
revoke all on function public.safety_purge_photos(integer) from public, anon;
grant execute on function public.safety_purge_photos(integer) to authenticated, service_role;

alter function public.safety_revert_upload(bigint, text, text, jsonb) rename to safety_revert_upload__locked;
revoke all on function public.safety_revert_upload__locked(bigint, text, text, jsonb) from public, anon, authenticated;
create function public.safety_revert_upload(p_id bigint, p_by text, p_reason text default null, p_marks jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_staff() then
    raise exception '로그인한 직원만 쓸 수 있어요' using errcode = '42501';
  end if;
  return public.safety_revert_upload__locked(p_id, p_by, p_reason, p_marks);
end $$;
revoke all on function public.safety_revert_upload(bigint, text, text, jsonb) from public, anon;
grant execute on function public.safety_revert_upload(bigint, text, text, jsonb) to authenticated, service_role;

alter function public.safety_log_day(text, date) rename to safety_log_day__locked;
revoke all on function public.safety_log_day__locked(text, date) from public, anon, authenticated;
create function public.safety_log_day(p_driver text, p_day date) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_viewer() then
    raise exception '로그인해야 볼 수 있어요' using errcode = '42501';
  end if;
  return public.safety_log_day__locked(p_driver, p_day);
end $$;
revoke all on function public.safety_log_day(text, date) from public, anon;
grant execute on function public.safety_log_day(text, date) to authenticated, service_role;

alter function public.safety_push_status() rename to safety_push_status__locked;
revoke all on function public.safety_push_status__locked() from public, anon, authenticated;
create function public.safety_push_status() returns table(driver_name text, platform text, icon_last_at timestamptz, browser_last_at timestamptz, perm text, push_on boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('anon', 'authenticated') and not public.is_viewer() then
    raise exception '로그인해야 볼 수 있어요' using errcode = '42501';
  end if;
  return query select * from public.safety_push_status__locked();
end $$;
revoke all on function public.safety_push_status() from public, anon;
grant execute on function public.safety_push_status() to authenticated, service_role;
commit;
