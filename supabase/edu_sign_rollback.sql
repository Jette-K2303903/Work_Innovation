-- 교육 서명 설계안 되돌리기 (edu_sign_1_schema.sql 을 실행한 뒤에만 의미 있음)
-- 주의 : 서명 기록까지 모두 지워집니다. 실제 서명이 쌓인 뒤에는 실행하지 말고 먼저 백업하세요.
set lock_timeout = '5s';
begin;
drop function if exists public.edu_status(bigint);
drop function if exists public.edu_sign(text, text, bigint, int, jsonb, text, text, jsonb);
drop function if exists public.edu_pending(text, text);
drop function if exists public.edu_is_target(public.edu_notices, text);
drop function if exists public.edu_driver_vehicle(text, text);
alter table if exists public.edu_resign_requests drop constraint if exists edu_resign_done_fk;
drop table if exists public.edu_signatures;
drop table if exists public.edu_resign_requests;
drop table if exists public.edu_notice_versions;
drop table if exists public.edu_notices;
drop function if exists public.edu_notice_guard();
drop function if exists public.edu_signature_guard();
drop function if exists public.edu_version_guard();
commit;
