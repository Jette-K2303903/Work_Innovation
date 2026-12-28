-- =====================================================================
-- 영수증 잠그기 (영수증 사진 저장소 비공개 전환 ③단계)
-- 하는 일 : 비용 정산 영수증(expense_receipts) · 사진 정리 목록(expense_photo_purge) · 영수증 사진 저장소(expense-receipts)를
--           '로그인한 직원'만 쓰게 바꿉니다. 보기는 사무실 · 현장 · 게스트(is_viewer), 저장 · 수정 · 삭제는 사무실 · 현장(is_staff).
--           7일 지난 삭제 건 정리 함수(purge_expense_receipts)도 직원만 부를 수 있게 하고, 서버 예약 작업(cron)은 그대로 돌게 둡니다.
--           shared_login_3_lock.sql 중 영수증 줄만 따로 뺀 것입니다. 나머지 표는 그대로 열려 있습니다.
-- 실행 전 : ① 비용 정산 화면 수정(v2.26.12.087 · 영수증 사진 기한 있는 링크)이 사이트에 올라가 있어야 합니다.
--           ② 노트북 영수증 시험 등 사이트 밖 프로그램이 공개 키(anon)로 이 표나 사진을 읽지 않아야 합니다. (비공개 키는 그대로 됨)
--           업무 시간이 끝난 뒤 실행 권장. 직원이 다시 로그인할 필요는 없습니다. (이미 공용 계정으로 로그인 중)
-- 되돌리기 : receipt_lock_rollback.sql
-- =====================================================================
begin;
-- 다른 작업 중인 표가 잠겨 있으면 기다리지 않고 5초 안에 멈춥니다. (화면이 멈추는 일 방지, 아무것도 바뀌지 않음 → 잠시 뒤 다시 실행)
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 영수증 표
alter policy "test anon select" on public.expense_receipts to authenticated using (public.is_viewer());
alter policy "test anon insert" on public.expense_receipts to authenticated with check (public.is_staff());
alter policy "test anon update" on public.expense_receipts to authenticated using (public.is_staff()) with check (public.is_staff());
alter policy "test anon delete" on public.expense_receipts to authenticated using (public.is_staff());
-- 지울 사진 목록 (7일 지난 삭제 건)
alter policy "expense_photo_purge_select" on public.expense_photo_purge to authenticated using (public.is_staff());
alter policy "expense_photo_purge_delete" on public.expense_photo_purge to authenticated using (public.is_staff());
-- 표 통째 비우기(TRUNCATE)는 규칙(RLS)이 막지 못하므로 권한을 뺍니다.
revoke truncate on table public.expense_receipts, public.expense_photo_purge from anon, authenticated;
-- 영수증 사진 저장소
alter policy "expense receipts select" on storage.objects to authenticated using (bucket_id = 'expense-receipts' and public.is_viewer());
alter policy "expense receipts insert" on storage.objects to authenticated with check (bucket_id = 'expense-receipts' and public.is_staff());
alter policy "expense receipts delete" on storage.objects to authenticated using (bucket_id = 'expense-receipts' and public.is_staff());

-- 정리 함수 : 원래 함수는 이름을 바꿔 숨기고, 같은 이름의 확인용 함수가 직원인지 본 뒤 부릅니다.
-- 서버 예약 작업(cron · purge-expense-receipts 매시 17분)은 로그인 토큰이 없어 그대로 통과합니다.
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

commit;

-- 확인 (실행 뒤 따로 돌려 보기 · 바꾸는 것 없음)
-- select tablename, policyname, roles::text, qual, with_check from pg_policies
--  where (schemaname = 'public' and tablename in ('expense_receipts', 'expense_photo_purge'))
--     or (schemaname = 'storage' and policyname like 'expense receipts%');      -- 모두 {authenticated} 이고 is_viewer / is_staff 가 들어 있어야 함
-- select proname from pg_proc where proname like 'purge_expense_receipts%';      -- purge_expense_receipts · purge_expense_receipts__locked 2개
