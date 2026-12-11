-- =====================================================================
-- 공용 로그인(B안) 3단계 : 사무실 전용 자료 잠그기
-- 실행 시점 : PR을 합치고 배포한 뒤, 사무실 · 현장 직원이 모두 한 번씩 다시 로그인한 다음
-- 먼저 할 일 : Supabase 대시보드 > Authentication > Sign In / Providers 에서
--             "Allow new users to sign up" 를 끕니다. (모르는 사람이 가입해서 로그인 상태가 되는 것 방지.
--             표 잠금은 is_staff() 로 공용 계정만 통과하지만, 정리 함수 실행 권한은 로그인 사용자 전체에 열립니다.)
-- 하는 일   : 아래 표 · 저장소 · 함수는 '로그인한 직원'만 쓸 수 있게 바꿉니다.
--   비용 · 영수증 · 인수인계 · 이슈시트 · 안전점검 관리 · 문자 템플릿 · 매장/제품정보 · 때때 피드백 · 업로드 기록,
--   설정 저장, 배차/주문 올리기 · 지우기, 센터 추가/수정/삭제,
--   영수증 사진(expense-receipts) · 이슈 사진(issue-photos), 안전사진 삭제,
--   비용예산 교체 · 정리(purge) 함수.
-- 그대로 열어 두는 것 (로그인 전 화면 · 기사 화면 · 안전점검 화면이 씀) :
--   배차/주문/설정/센터 읽기, 배차 수정(기사 배송 처리), 연락처, 파렛트, 원앤원 재고, 업로드 내역(특이사항),
--   특이사항 사진(incident-photos), 기사 동의 · 위치 · 기록, 서명, 안전사진 올리기, 오류 기록.
-- 되돌리기 : shared_login_rollback.sql 의 [3단계 되돌리기]
-- =====================================================================
begin;

alter policy "test anon select" on public.cost_budget_rows to authenticated using (public.is_staff());
alter policy "test anon select" on public.cost_cards to authenticated using (public.is_staff());
alter policy "test anon insert" on public.cost_cards to authenticated with check (public.is_staff());
alter policy "test anon update" on public.cost_cards to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.cost_cards to authenticated using (public.is_staff());
alter policy "test anon select" on public.expense_receipts to authenticated using (public.is_staff());
alter policy "test anon insert" on public.expense_receipts to authenticated with check (public.is_staff());
alter policy "test anon update" on public.expense_receipts to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.expense_receipts to authenticated using (public.is_staff());
alter policy "expense_photo_purge_select" on public.expense_photo_purge to authenticated using (public.is_staff());
alter policy "expense_photo_purge_delete" on public.expense_photo_purge to authenticated using (public.is_staff());
alter policy "hoi_select" on public.handover_items to authenticated using (public.is_staff());
alter policy "hoi_insert" on public.handover_items to authenticated with check (public.is_staff());
alter policy "hoi_update" on public.handover_items to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "hoi_delete" on public.handover_items to authenticated using (public.is_staff());
alter policy "isl_select" on public.issue_sheet_logs to authenticated using (public.is_staff());
alter policy "isl_insert" on public.issue_sheet_logs to authenticated with check (public.is_staff());
alter policy "ism_select" on public.issue_sheet_messages to authenticated using (public.is_staff());
alter policy "ism_insert" on public.issue_sheet_messages to authenticated with check (public.is_staff());
alter policy "issue_sheet_photos_select" on public.issue_sheet_photos to authenticated using (public.is_staff());
alter policy "issue_sheet_photos_insert" on public.issue_sheet_photos to authenticated with check (public.is_staff());
alter policy "issue_sheet_photos_update" on public.issue_sheet_photos to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "isr_select" on public.issue_sheet_reads to authenticated using (public.is_staff());
alter policy "isr_insert" on public.issue_sheet_reads to authenticated with check (public.is_staff());
alter policy "isr_update" on public.issue_sheet_reads to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "issue_sheet_rows_select" on public.issue_sheet_rows to authenticated using (public.is_staff());
alter policy "issue_sheet_rows_insert" on public.issue_sheet_rows to authenticated with check (public.is_staff());
alter policy "issue_sheet_rows_update" on public.issue_sheet_rows to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "issue_sheet_rows_delete" on public.issue_sheet_rows to authenticated using (public.is_staff());
alter policy "iti_select" on public.issue_tab_items to authenticated using (public.is_staff());
alter policy "iti_insert" on public.issue_tab_items to authenticated with check (public.is_staff());
alter policy "iti_update" on public.issue_tab_items to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "iti_delete" on public.issue_tab_items to authenticated using (public.is_staff());
alter policy "ito_select" on public.issue_tab_out to authenticated using (public.is_staff());
alter policy "ito_insert" on public.issue_tab_out to authenticated with check (public.is_staff());
alter policy "ito_update" on public.issue_tab_out to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "ito_delete" on public.issue_tab_out to authenticated using (public.is_staff());
alter policy "safety_exc_select" on public.safety_exceptions to authenticated using (public.is_staff());
alter policy "safety_exc_insert" on public.safety_exceptions to authenticated with check (public.is_staff());
alter policy "safety_exc_update" on public.safety_exceptions to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "safety_exc_delete" on public.safety_exceptions to authenticated using (public.is_staff());
alter policy "safety_photo_purge_select" on public.safety_photo_purge to authenticated using (public.is_staff());
alter policy "safety_photo_purge_delete" on public.safety_photo_purge to authenticated using (public.is_staff());
alter policy "safety select" on public.safety_uploads to authenticated using (public.is_staff());
alter policy "safety_uploads_update" on public.safety_uploads to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "safety_weekly_reports_select" on public.safety_weekly_reports to authenticated using (public.is_staff());
alter policy "sms_templates_select" on public.sms_templates to authenticated using (public.is_staff());
alter policy "sms_templates_insert" on public.sms_templates to authenticated with check (public.is_staff());
alter policy "sms_templates_update" on public.sms_templates to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "sms_templates_delete" on public.sms_templates to authenticated using (public.is_staff());
alter policy "store_master_select" on public.store_master to authenticated using (public.is_staff());
alter policy "store_master_insert" on public.store_master to authenticated with check (public.is_staff());
alter policy "store_master_update" on public.store_master to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "store_master_delete" on public.store_master to authenticated using (public.is_staff());
alter policy "product_master_select" on public.product_master to authenticated using (public.is_staff());
alter policy "product_master_insert" on public.product_master to authenticated with check (public.is_staff());
alter policy "product_master_update" on public.product_master to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "product_master_delete" on public.product_master to authenticated using (public.is_staff());
alter policy "ttf_select" on public.ttaettae_feedback to authenticated using (public.is_staff());
alter policy "ttf_insert" on public.ttaettae_feedback to authenticated with check (public.is_staff());
alter policy "ttf_update" on public.ttaettae_feedback to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "ttf_delete" on public.ttaettae_feedback to authenticated using (public.is_staff());
alter policy "test anon select" on public.upload_batches to authenticated using (public.is_staff());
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
alter policy "expense receipts select" on storage.objects to authenticated using (bucket_id = 'expense-receipts' and public.is_staff());
alter policy "expense receipts insert" on storage.objects to authenticated with check (bucket_id = 'expense-receipts' and public.is_staff());
alter policy "expense receipts delete" on storage.objects to authenticated using (bucket_id = 'expense-receipts' and public.is_staff());
alter policy "issue_photos_select" on storage.objects to authenticated using (bucket_id = 'issue-photos' and public.is_staff());
alter policy "issue_photos_insert" on storage.objects to authenticated with check (bucket_id = 'issue-photos' and public.is_staff());
alter policy "safety photos delete" on storage.objects to authenticated using (bucket_id = 'safety-photos' and public.is_staff());
revoke execute on function public.purge_expense_receipts() from public, anon;
grant execute on function public.purge_expense_receipts() to authenticated, service_role;
revoke execute on function public.purge_issue_sheet_history(integer) from public, anon;
grant execute on function public.purge_issue_sheet_history(integer) to authenticated, service_role;
revoke execute on function public.replace_cost_budget(jsonb) from public, anon;
grant execute on function public.replace_cost_budget(jsonb) to authenticated, service_role;
revoke execute on function public.safety_purge_photos(integer) from public, anon;
grant execute on function public.safety_purge_photos(integer) to authenticated, service_role;

commit;
