-- 서명부 교육 요약 (공지 판마다 한 줄) · 2026-12-28
--  · 공지 판 표(edu_notice_versions)는 서명이 생기면 잠겨서(edu_version_guard) 요약을 그 표에 넣을 수 없어 따로 둠
--  · draft      : 때때 글 읽기가 원문에서 고른 문장 (공지 저장 · 서명관리 열 때 화면이 자동으로 받아 둠)
--  · summary    : 사람이 확인 · 고친 요약 (서명부 출력 때 저장) · 확인한 사람 · 시각
--  · content_sha: 받을 때 판의 내용 확인값. 판 내용이 바뀌면 화면이 초안을 새로 받음
--  · 직원(is_staff)만 읽기 · 쓰기, 지우기 없음
create table if not exists public.edu_summaries (
  notice_id    bigint  not null,
  version      integer not null,
  content_sha  text    not null,
  draft        text    check (char_length(draft) <= 4000),
  draft_engine text    check (char_length(draft_engine) <= 60),
  draft_at     timestamptz,
  draft_error  text    check (char_length(draft_error) <= 60),
  summary      text    check (char_length(summary) <= 300),
  summary_from text    check (summary_from in ('ttae', 'hand', 'auto')),
  confirmed_by text    check (char_length(confirmed_by) <= 60),
  confirmed_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (notice_id, version),
  foreign key (notice_id, version) references public.edu_notice_versions (notice_id, version) on delete restrict
);

create or replace function public.edu_summaries_touch() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists edu_summaries_touch on public.edu_summaries;
create trigger edu_summaries_touch before insert or update on public.edu_summaries
  for each row execute function public.edu_summaries_touch();

alter table public.edu_summaries enable row level security;
drop policy if exists "edu summaries staff read" on public.edu_summaries;
drop policy if exists "edu summaries staff insert" on public.edu_summaries;
drop policy if exists "edu summaries staff update" on public.edu_summaries;
create policy "edu summaries staff read"   on public.edu_summaries for select to authenticated using (public.is_staff());
create policy "edu summaries staff insert" on public.edu_summaries for insert to authenticated with check (public.is_staff());
create policy "edu summaries staff update" on public.edu_summaries for update to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.edu_summaries from anon;
grant select, insert, update on public.edu_summaries to authenticated;
-- 기본 권한으로 authenticated 에 붙는 지우기 · 비우기 등은 뺌 (2026-12-28 적용: edu_summaries_no_delete)
revoke delete, truncate, references, trigger on public.edu_summaries from authenticated;

-- 되돌리기 (필요할 때만)
-- drop table if exists public.edu_summaries; drop function if exists public.edu_summaries_touch();
