-- =====================================================================
-- 영수증 잠그기 되돌리기 (receipt_lock.sql 이전으로)
-- 영수증 표 · 사진 정리 목록 · 영수증 사진 저장소 규칙을 다시 로그인 없이(anon) 쓸 수 있게 열고, 정리 함수를 원래대로 돌립니다.
-- 저장소 비공개(receipt_bucket_private.sql)는 따로 되돌립니다 (receipt_bucket_private_rollback.sql).
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter policy "test anon select" on public.expense_receipts to anon, authenticated using (true);
alter policy "test anon insert" on public.expense_receipts to anon, authenticated with check (true);
alter policy "test anon update" on public.expense_receipts to anon, authenticated using (true) with check (true);
alter policy "test anon delete" on public.expense_receipts to anon, authenticated using (true);
alter policy "expense_photo_purge_select" on public.expense_photo_purge to anon, authenticated using (true);
alter policy "expense_photo_purge_delete" on public.expense_photo_purge to anon, authenticated using (true);
grant truncate on table public.expense_receipts, public.expense_photo_purge to anon, authenticated;
alter policy "expense receipts select" on storage.objects to anon, authenticated using (bucket_id = 'expense-receipts');
alter policy "expense receipts insert" on storage.objects to anon, authenticated with check (bucket_id = 'expense-receipts');
alter policy "expense receipts delete" on storage.objects to anon, authenticated using (bucket_id = 'expense-receipts');

drop function if exists public.purge_expense_receipts();
alter function public.purge_expense_receipts__locked() rename to purge_expense_receipts;
grant execute on function public.purge_expense_receipts() to public, anon, authenticated, service_role;

commit;
