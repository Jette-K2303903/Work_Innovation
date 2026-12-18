-- =====================================================================
-- 공용 로그인(B안) 1단계 : 준비
-- 실행 시점 : 이 PR을 합치기(merge) "전에" Supabase SQL Editor에서 한 번 실행
-- 하는 일   :
--   1) 로그인한 직원인지 판단하는 함수 public.is_staff() 를 만듭니다.
--   2) 지금 '로그인 안 한 사용자(anon)'만 쓸 수 있던 규칙을
--      '로그인한 사용자(authenticated)'도 똑같이 쓸 수 있게 넓힙니다.
--      (새 로그인은 Supabase 로그인 토큰을 쓰므로, 이걸 먼저 해야 로그인 후에도
--       연락처 · 파렛트 · 업로드 내역 등이 지금처럼 보입니다.)
--   3) Supabase 로그인 계정 3개(사무실 · 현장 · 게스트)를 만듭니다.
--      비밀번호는 지금 auth_credentials 에 있는 것을 그대로 옮기므로 바뀌지 않습니다.
--   4) 게스트(보기 전용)까지 포함해 '볼 수 있는 사람'인지 판단하는 함수 public.is_viewer() 를 만듭니다.
-- 이 파일만 실행해서는 화면 동작이 바뀌지 않습니다. (anon 권한은 그대로)
-- 여러 번 실행해도 됩니다. 12월 11일에 이미 실행했으므로, 다시 실행하면 게스트 계정과 is_viewer() 만 새로 생깁니다.
-- 되돌리기 : shared_login_rollback.sql 의 [1단계 되돌리기]
-- =====================================================================
begin;
-- 다른 작업 중인 표가 잠겨 있으면 기다리지 않고 5초 안에 멈춥니다. (화면이 멈추는 일 방지, 아무것도 바뀌지 않음 → 잠시 뒤 다시 실행)
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 1) 로그인한 직원(사무실 · 현장 공용 계정)인지 확인
create or replace function public.is_staff()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('office', 'field'), false)
$$;
revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to anon, authenticated, service_role;

-- 볼 수 있는 사람 = 직원(사무실 · 현장) + 게스트(보기 전용). 읽기 규칙에만 씁니다. (쓰기 규칙은 is_staff)
create or replace function public.is_viewer()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('office', 'field', 'guest'), false)
$$;
revoke all on function public.is_viewer() from public;
grant execute on function public.is_viewer() to anon, authenticated, service_role;

-- 2) anon 전용 규칙을 로그인한 사용자도 쓰도록 넓히기
alter policy "test anon delete" on public.app_settings to anon, authenticated;
alter policy "test anon insert" on public.app_settings to anon, authenticated;
alter policy "test anon select" on public.app_settings to anon, authenticated;
alter policy "test anon update" on public.app_settings to anon, authenticated;
alter policy "test anon delete" on public.contacts to anon, authenticated;
alter policy "test anon insert" on public.contacts to anon, authenticated;
alter policy "test anon select" on public.contacts to anon, authenticated;
alter policy "test anon update" on public.contacts to anon, authenticated;
alter policy "test anon select" on public.cost_budget_rows to anon, authenticated;
alter policy "test anon delete" on public.cost_cards to anon, authenticated;
alter policy "test anon insert" on public.cost_cards to anon, authenticated;
alter policy "test anon select" on public.cost_cards to anon, authenticated;
alter policy "test anon update" on public.cost_cards to anon, authenticated;
alter policy "test anon delete" on public.dispatch_data to anon, authenticated;
alter policy "test anon insert" on public.dispatch_data to anon, authenticated;
alter policy "test anon select" on public.dispatch_data to anon, authenticated;
alter policy "test anon update" on public.dispatch_data to anon, authenticated;
alter policy "test anon delete" on public.expense_receipts to anon, authenticated;
alter policy "test anon insert" on public.expense_receipts to anon, authenticated;
alter policy "test anon select" on public.expense_receipts to anon, authenticated;
alter policy "test anon update" on public.expense_receipts to anon, authenticated;
alter policy "test anon delete" on public.incident_records to anon, authenticated;
alter policy "test anon insert" on public.incident_records to anon, authenticated;
alter policy "test anon select" on public.incident_records to anon, authenticated;
alter policy "test anon update" on public.incident_records to anon, authenticated;
alter policy "test anon delete" on public.logistics_centers to anon, authenticated;
alter policy "test anon insert" on public.logistics_centers to anon, authenticated;
alter policy "test anon select" on public.logistics_centers to anon, authenticated;
alter policy "test anon update" on public.logistics_centers to anon, authenticated;
alter policy "anon delete (upload replace, retention)" on public.order_data to anon, authenticated;
alter policy "test anon insert" on public.order_data to anon, authenticated;
alter policy "test anon select" on public.order_data to anon, authenticated;
alter policy "test anon delete" on public.pallet_records to anon, authenticated;
alter policy "test anon insert" on public.pallet_records to anon, authenticated;
alter policy "test anon select" on public.pallet_records to anon, authenticated;
alter policy "test anon update" on public.pallet_records to anon, authenticated;
alter policy "test anon delete" on public.upload_batches to anon, authenticated;
alter policy "test anon insert" on public.upload_batches to anon, authenticated;
alter policy "test anon select" on public.upload_batches to anon, authenticated;
alter policy "incident photos delete" on storage.objects to anon, authenticated;
alter policy "incident photos insert" on storage.objects to anon, authenticated;
alter policy "incident photos select" on storage.objects to anon, authenticated;
alter policy "expense receipts delete" on storage.objects to anon, authenticated;
alter policy "expense receipts insert" on storage.objects to anon, authenticated;
alter policy "expense receipts select" on storage.objects to anon, authenticated;

-- 3) 공용 계정 3개 (이메일은 로그인 아이디 용도일 뿐, 실제로 메일을 받지 않는 주소)
--    office@shared-login.invalid / field@shared-login.invalid / guest@shared-login.invalid
--    비밀번호 해시는 auth_credentials 에서 그대로 복사합니다. (값은 이 파일에 없음)
with src as (
  select c.role,
         c.role || '@shared-login.invalid' as email,
         c.password_hash
  from public.auth_credentials c
  where c.role in ('office', 'field', 'guest')
    and not exists (select 1 from auth.users u where u.email = c.role || '@shared-login.invalid')
), ins as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
         s.email, s.password_hash, now(),
         jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', s.role),
         jsonb_build_object('shared_login', true), now(), now(),
         '', '', '', ''
  from src s
  returning id, email
)
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select i.id::text, i.id,
       jsonb_build_object('sub', i.id::text, 'email', i.email, 'email_verified', true, 'phone_verified', false),
       'email', now(), now(), now()
from ins i;

commit;

-- 확인 (3줄이 나오면 정상)
-- select email, raw_app_meta_data ->> 'role' as role from auth.users where email like '%@shared-login.invalid';

-- 나중에 공용 비밀번호를 바꿀 때는 두 곳을 함께 바꿉니다. ('새 비밀번호' 자리에 입력, office · field · guest 중 하나)
-- update public.auth_credentials set password_hash = extensions.crypt('새 비밀번호', extensions.gen_salt('bf')) where role = 'office';
-- update auth.users u set encrypted_password = c.password_hash, updated_at = now()
--   from public.auth_credentials c where c.role = 'office' and u.email = c.role || '@shared-login.invalid';
