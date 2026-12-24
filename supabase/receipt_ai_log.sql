-- 영수증 자동 읽기 사용 기록 (receipt_ai_log)  — 준비만 함, 진수님 승인 후 Supabase SQL 편집기에서 실행
--  - 비용 정산 › 영수증 업로드에서 폰 안 판독기를 쓸 때마다 한 줄씩 쌓음 (사진 · 사진 속 글자 전체는 저장하지 않음)
--    kind 'read'  : 한 장 읽음. read_sec(읽은 초), status(여섯 칸 ok/check/none), ai(날짜 · 합계 · 가게 이름 판독값)
--    kind 'fail'  : 못 읽음. error(read-timeout / prepare-timeout / 안내 글)
--    kind 'save'  : 직원이 저장함. ai(판독값) · saved(저장값) · changed(다른 칸만 {ai, saved}) · changed_count
--    form_id 로 한 영수증 입력의 read/save 를 묶음. device(ios/android/pc) · threads(일꾼 수) · isolated(교차 출처 격리) · app_ver
--  - 직원 로그인(is_staff)만 쓰기 · 읽기. 공개 키(로그인 전)로는 못 씀
--  - 되돌리기: 맨 아래 주석의 drop 한 줄 (사이트 코드는 표가 없으면 기록을 조용히 끔)
create table if not exists public.receipt_ai_log (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  kind          text not null check (kind in ('read', 'fail', 'save')),
  form_id       text,
  receipt_id    uuid,
  read_sec      numeric,
  status        jsonb,
  ai            jsonb,
  saved         jsonb,
  changed       jsonb,
  changed_count int,
  error         text,
  device        text,
  threads       int,
  isolated      boolean,
  app_ver       text
);
create index if not exists receipt_ai_log_created_idx on public.receipt_ai_log (created_at desc);
alter table public.receipt_ai_log enable row level security;
drop policy if exists "receipt ai log staff insert" on public.receipt_ai_log;
drop policy if exists "receipt ai log staff read"   on public.receipt_ai_log;
create policy "receipt ai log staff insert" on public.receipt_ai_log for insert to authenticated with check (public.is_staff());
create policy "receipt ai log staff read"   on public.receipt_ai_log for select to authenticated using (public.is_staff());

-- 살펴보기 예시
--  평균 읽기 시간(기기별):   select device, count(*), round(avg(read_sec), 1) from receipt_ai_log where kind = 'read' group by 1;
--  칸별 '확인 필요' 비율:    select k, count(*) filter (where status->>k = 'check') * 100 / count(*) from receipt_ai_log, unnest(array['date','total','tax','biz','appr','vendor']) k where kind = 'read' group by k;
--  직원이 고친 값:           select created_at, changed from receipt_ai_log where kind = 'save' and changed_count > 0 order by created_at desc;
--
-- 되돌리기: drop table if exists public.receipt_ai_log;
