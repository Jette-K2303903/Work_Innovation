-- 관리자 설정 › API 관리 되돌리기 (ttae_api.sql 로 만든 것만 지움)
-- 먼저 Edge Function ttae-api 를 지우거나 사이트를 이전 버전으로 돌린 뒤 실행하세요.
-- 사이트 화면은 서버 함수가 없으면 'API 관리를 쓸 수 없어요'로 보이고, 다른 기능에는 영향이 없습니다.
begin;
set local lock_timeout = '5s';
delete from vault.secrets where name = 'ttae_api_key';
drop function if exists public.ttae_api_key_put(text, text);
drop function if exists public.ttae_api_key_get();
drop function if exists public.ttae_api_key_clear();
drop table if exists public.ttae_api_settings;
commit;
