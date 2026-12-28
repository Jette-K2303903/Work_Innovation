-- =====================================================================
-- 관리자 설정 › API 관리 : 때때 API 키와 기능 스위치 보관
-- 실행 시점 : Edge Function ttae-api 를 올리기 "전에" Supabase SQL Editor 에서 한 번 (진수님 승인 후)
-- 하는 일   :
--   1) 설정 표 public.ttae_api_settings (한 줄) : 기능 스위치(글 읽기 · 영수증 · 숫자), 때때 주소,
--      키의 끝 4자리 · 저장한 때, 마지막 연결 확인 결과. 키 자체는 이 표에 없음.
--   2) 키는 Supabase 금고(Vault, vault.secrets)에 'ttae_api_key' 이름으로 암호화해 보관.
--   3) 표와 함수는 서버(service_role, 곧 Edge Function ttae-api)만 씀.
--      공개 키(anon) · 로그인한 직원(authenticated) 둘 다 직접 읽거나 쓸 수 없음 → 키가 브라우저로 내려가지 않음.
-- 여러 번 실행해도 됩니다. 되돌리기 : ttae_api_rollback.sql
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table if not exists public.ttae_api_settings (
  id          smallint primary key default 1 check (id = 1),
  base_url    text        not null default 'https://ttaettae-brain.jette-miryang.workers.dev',
  features    jsonb       not null default '{"text": false, "receipt": false, "digit": false}'::jsonb,
  key_tail    text,                    -- 화면 표시용 끝 4자리
  key_set_at  timestamptz,
  key_set_by  text,                    -- 'office' 같은 로그인 역할 (공용 계정이라 사람 이름은 없음)
  last_test   jsonb,                   -- { at, results: { text: {ok, status, error}, ... } }
  updated_at  timestamptz not null default now()
);
insert into public.ttae_api_settings (id) values (1) on conflict (id) do nothing;

alter table public.ttae_api_settings enable row level security;   -- 정책 없음 = 공개 키 · 직원 로그인 모두 못 봄
revoke all on table public.ttae_api_settings from anon, authenticated, public;
grant select, insert, update on table public.ttae_api_settings to service_role;

-- 키 저장 / 바꾸기 (금고에 이름 'ttae_api_key' 로 한 개만)
create or replace function public.ttae_api_key_put(p_key text, p_who text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if p_key is null or p_key !~ '^ak_[A-Za-z0-9_-]{16,128}$' then raise exception 'BAD_KEY'; end if;
  select id into v_id from vault.secrets where name = 'ttae_api_key';
  if v_id is null then
    perform vault.create_secret(p_key, 'ttae_api_key', '온라인오피스 › API 관리 · 때때 API 키');
  else
    perform vault.update_secret(v_id, p_key);
  end if;
  update public.ttae_api_settings
     set key_tail = right(p_key, 4), key_set_at = now(), key_set_by = left(coalesce(p_who, ''), 20), updated_at = now()
   where id = 1;
end $$;

-- 키 읽기 (서버 함수가 때때를 부를 때만)
create or replace function public.ttae_api_key_get()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'ttae_api_key' limit 1
$$;

-- 키 지우기
create or replace function public.ttae_api_key_clear()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where name = 'ttae_api_key';
  update public.ttae_api_settings set key_tail = null, key_set_at = null, key_set_by = null, updated_at = now() where id = 1;
end $$;

revoke all on function public.ttae_api_key_put(text, text) from public, anon, authenticated;
revoke all on function public.ttae_api_key_get()          from public, anon, authenticated;
revoke all on function public.ttae_api_key_clear()        from public, anon, authenticated;
grant execute on function public.ttae_api_key_put(text, text) to service_role;
grant execute on function public.ttae_api_key_get()          to service_role;
grant execute on function public.ttae_api_key_clear()        to service_role;

commit;

-- 확인 (결과 : 표 1줄, anon · authenticated 는 false 3개)
-- select id, features, key_tail from public.ttae_api_settings;
-- select has_table_privilege('anon', 'public.ttae_api_settings', 'select'),
--        has_function_privilege('authenticated', 'public.ttae_api_key_get()', 'execute'),
--        has_function_privilege('anon', 'public.ttae_api_key_put(text, text)', 'execute');
