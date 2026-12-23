-- =====================================================================
-- 교육 서명 공지 · 서명관리 : DB (2026-12-23 진수님 승인 뒤 receipt-db 에 적용)
--   새 표 4개 + 함수 7개 · 기존 표는 건드리지 않습니다.
--   기존 일반 공지(app_settings.popup_notices)와 사진 업로드(safety_uploads)는 그대로 둡니다.
--
--   edu_notices          교육 공지 (기간 · 대상 · 지금 판 번호)
--   edu_notice_versions  판별 내용 (제목 · 내용 · 사진 · 동의 문구). 서명이 하나라도 붙은 판은 못 고침
--   edu_resign_requests  사무실이 특정 기사에게 보낸 '다시 서명 요청'
--   edu_signatures       서명 기록 (이름 · 차량번호 · 동의 항목 · 서명 그림 · 시각 · 판 번호)
--
--   서명 그림은 공개 저장소(signatures 버킷, 공개)에 올리지 않고 서명 기록 표 안에 PNG 로 함께 저장합니다.
--   표는 RLS 로 직원 로그인(is_staff)만 읽을 수 있고, 기사 화면(공개 키)은 아래 두 함수로만 씁니다.
--   기사 1명 서명 1건 ≈ 10~30KB → 31명 × 월 4건이면 한 해 약 40MB 이하.
-- =====================================================================
set lock_timeout = '5s';
set statement_timeout = '60s';

begin;

-- ---------- 1. 표 ----------
create table public.edu_notices (
  id              bigint generated always as identity primary key,
  start_date      date not null,
  end_date        date not null,
  current_version int  not null default 1 check (current_version >= 1),
  target_mode     text not null default 'auto' check (target_mode in ('auto', 'pick')),
  target_names    text[] not null default '{}',          -- pick : 대상 전체 / auto : 자동 대상에 더할 기사
  excluded        jsonb  not null default '[]'::jsonb,    -- [{ "name", "reason", "by", "at" }] 대상 제외
  trainer         text,                                   -- 교육 담당 (서명부 출력용)
  method          text not null default '서면 (모바일 공지)',
  created_by      text,
  created_at      timestamptz not null default now(),
  updated_by      text,
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,                            -- 서명이 있으면 지우지 않고 숨김만
  check (end_date >= start_date),
  check (jsonb_typeof(excluded) = 'array')
);

create table public.edu_notice_versions (
  notice_id   bigint not null references public.edu_notices(id) on delete restrict,
  version     int    not null check (version >= 1),
  title       text   not null check (length(title) between 1 and 120),
  content     text   not null check (length(content) between 1 and 8000),
  photos      jsonb  not null default '[]'::jsonb,        -- [{ path, thumb_path, url, thumb_url, name }] 최대 5
  agree_items jsonb  not null,                            -- 기사님이 체크하는 문구 1~3개
  content_sha text   not null,                            -- 무엇에 서명했는지 고정 (트리거가 채움)
  created_by  text,
  created_at  timestamptz not null default now(),
  primary key (notice_id, version),
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 5),
  check (jsonb_typeof(agree_items) = 'array' and jsonb_array_length(agree_items) between 1 and 3)
);

create table public.edu_resign_requests (
  id                bigint generated always as identity primary key,
  notice_id         bigint not null references public.edu_notices(id) on delete restrict,
  driver_name       text   not null check (length(driver_name) between 1 and 40),
  reason            text   not null check (length(reason) between 1 and 200),
  due_date          date,
  requested_by      text,
  requested_at      timestamptz not null default now(),
  done_signature_id bigint,
  cancelled_at      timestamptz,
  cancelled_by      text
);
-- 한 기사에게 같은 공지의 '열린 요청'은 하나만
create unique index edu_resign_open_uq on public.edu_resign_requests (notice_id, driver_name)
  where done_signature_id is null and cancelled_at is null;

create table public.edu_signatures (
  id          bigint generated always as identity primary key,
  notice_id   bigint not null,
  version     int    not null,
  driver_name text   not null check (length(driver_name) between 1 and 40),
  vehicle_no  text,
  agreed      jsonb  not null,                             -- 체크한 동의 문구 그대로 복사
  sign_png    text   not null check (sign_png like 'data:image/png;base64,%' and length(sign_png) between 500 and 200000),
  sign_sha    text   not null,
  signed_at   timestamptz not null default now(),          -- 서버 시각
  in_period   boolean not null,                            -- 게시 기간 안 서명인지
  request_id  bigint references public.edu_resign_requests(id),
  device      text,
  sign_meta   jsonb,                                       -- { strokes, height_ratio, ms, photos_seen } 자동 점검 · 사진 확인 수
  review      text check (review in ('ok', 'suspect')),     -- 사무실 확인 : 정상 / 다시 받을 서명
  reviewed_by text,
  reviewed_at timestamptz,
  foreign key (notice_id, version) references public.edu_notice_versions (notice_id, version) on delete restrict
);
create index edu_signatures_notice_driver on public.edu_signatures (notice_id, driver_name, signed_at desc);
alter table public.edu_resign_requests
  add constraint edu_resign_done_fk foreign key (done_signature_id) references public.edu_signatures(id);

-- ---------- 2. 잠금 : 서명이 붙은 판은 고칠 수도 지울 수도 없음 · 서명 기록은 고칠 수 없음 ----------
create or replace function public.edu_version_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and exists (
       select 1 from public.edu_signatures s where s.notice_id = old.notice_id and s.version = old.version) then
    raise exception 'EDU_VERSION_LOCKED' using hint = '서명이 있는 판은 고칠 수 없어요. 새 판으로 저장하세요.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.content_sha := encode(sha256(convert_to(
      new.title || E'\n' || new.content || E'\n' || new.photos::text || E'\n' || new.agree_items::text, 'UTF8')), 'hex');
  return new;
end $$;
create trigger edu_version_guard before insert or update or delete on public.edu_notice_versions
  for each row execute function public.edu_version_guard();

create or replace function public.edu_signature_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  -- 사무실 확인 표시(review · reviewed_by · reviewed_at)만 바꿀 수 있고, 서명 내용과 시각은 그대로
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'review' - 'reviewed_by' - 'reviewed_at') = (to_jsonb(old) - 'review' - 'reviewed_by' - 'reviewed_at') then
    new.reviewed_at := now();
    return new;
  end if;
  raise exception 'EDU_SIGNATURE_READONLY' using hint = '서명 기록은 고치거나 지울 수 없어요.';
end $$;
create trigger edu_signature_guard before update or delete on public.edu_signatures
  for each row execute function public.edu_signature_guard();

-- 판 번호는 올라가기만 하고, 그 판의 내용이 있어야 함
create or replace function public.edu_notice_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.current_version < old.current_version then raise exception 'EDU_VERSION_BACKWARD'; end if;
  if not exists (select 1 from public.edu_notice_versions v where v.notice_id = new.id and v.version = new.current_version) then
    raise exception 'EDU_VERSION_MISSING';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger edu_notice_guard before update on public.edu_notices
  for each row execute function public.edu_notice_guard();

-- ---------- 3. 권한 : 직원(사무실 · 현장 공용 로그인)만 읽고 씀 · 기사 화면은 함수로만 ----------
alter table public.edu_notices          enable row level security;
alter table public.edu_notice_versions  enable row level security;
alter table public.edu_resign_requests  enable row level security;
alter table public.edu_signatures       enable row level security;

create policy "edu notices staff read"    on public.edu_notices for select to authenticated using (public.is_staff());
create policy "edu notices staff insert"  on public.edu_notices for insert to authenticated with check (public.is_staff());
create policy "edu notices staff update"  on public.edu_notices for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "edu versions staff read"   on public.edu_notice_versions for select to authenticated using (public.is_staff());
create policy "edu versions staff insert" on public.edu_notice_versions for insert to authenticated with check (public.is_staff());
create policy "edu versions staff update" on public.edu_notice_versions for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "edu resign staff read"     on public.edu_resign_requests for select to authenticated using (public.is_staff());
create policy "edu resign staff insert"   on public.edu_resign_requests for insert to authenticated with check (public.is_staff());
create policy "edu resign staff update"   on public.edu_resign_requests for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "edu signatures staff read" on public.edu_signatures for select to authenticated using (public.is_staff());
create policy "edu signatures staff review" on public.edu_signatures for update to authenticated using (public.is_staff()) with check (public.is_staff());
-- 서명 기록은 insert 정책 없음 : edu_sign() 함수로만 들어감

-- Supabase 기본 권한(새 표에 anon · authenticated 모든 권한, TRUNCATE 포함)을 먼저 걷어 냄
revoke all on public.edu_notices, public.edu_notice_versions, public.edu_resign_requests, public.edu_signatures from public, anon, authenticated;
grant select, insert, update on public.edu_notices, public.edu_notice_versions, public.edu_resign_requests to authenticated;
grant select on public.edu_signatures to authenticated;
grant update (review, reviewed_by, reviewed_at) on public.edu_signatures to authenticated;

-- ---------- 4. 기사 확인 : 이름 + 차량번호 뒤 4자리 (기사 페이지 로그인과 같은 기준, 최근 31일 월임 배차) ----------
create or replace function public.edu_driver_vehicle(p_driver text, p_car4 text) returns text
language sql stable security definer set search_path = public as $$
  select d.vehicle_no
  from public.dispatch_data d
  where d.vehicle_type = '월임'
    and trim(d.driver_name) = trim(coalesce(p_driver, ''))
    and d.delivery_date >= (now() at time zone 'Asia/Seoul')::date - 31
    and right(regexp_replace(coalesce(d.vehicle_no, ''), '[^0-9]', '', 'g'), 4) = coalesce(p_car4, '')
  order by d.delivery_date desc
  limit 1
$$;
revoke execute on function public.edu_driver_vehicle(text, text) from public, anon, authenticated;
revoke execute on function public.edu_version_guard(), public.edu_signature_guard(), public.edu_notice_guard() from public, anon, authenticated;

-- 이 기사가 이 공지의 대상인지 (자동 대상 = 월임 기사 전체, 제외 명단 빼고 · 직접 고르기 = 명단에 있는 기사)
create or replace function public.edu_is_target(n public.edu_notices, p_driver text) returns boolean
language sql stable set search_path = public as $$
  select case when n.target_mode = 'pick' then p_driver = any(n.target_names) else true end
     and not exists (select 1 from jsonb_array_elements(n.excluded) e where e->>'name' = p_driver)
$$;

revoke execute on function public.edu_is_target(public.edu_notices, text) from public, anon, authenticated;

-- ---------- 5. 기사 화면 : 서명할 공지 목록 ----------
--   · 게시 기간 안 + 대상 + 지금 판에 서명 안 함  → 표시
--   · 열린 다시 서명 요청이 있으면 기간이 지났어도 표시
create or replace function public.edu_pending(p_driver text, p_car4 text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  nm text := trim(coalesce(p_driver, ''));
  today date := (now() at time zone 'Asia/Seoul')::date;
  out jsonb;
begin
  if public.edu_driver_vehicle(nm, p_car4) is null then return jsonb_build_object('ok', false, 'code', 'NOT_DRIVER'); end if;
  select coalesce(jsonb_agg(x order by x->>'end_date'), '[]'::jsonb) into out from (
    select jsonb_build_object(
             'notice_id', n.id, 'version', n.current_version, 'title', v.title, 'content', v.content,
             'photos', v.photos, 'agree_items', v.agree_items, 'start_date', n.start_date, 'end_date', n.end_date,
             'request', case when r.id is null then null else jsonb_build_object('id', r.id, 'reason', r.reason, 'due_date', r.due_date, 'requested_at', r.requested_at) end
           ) x
    from public.edu_notices n
    join public.edu_notice_versions v on v.notice_id = n.id and v.version = n.current_version
    left join public.edu_resign_requests r on r.notice_id = n.id and r.driver_name = nm and r.done_signature_id is null and r.cancelled_at is null
    where n.deleted_at is null
      and (
        r.id is not null
        or (today between n.start_date and n.end_date
            and public.edu_is_target(n, nm)
            and not exists (select 1 from public.edu_signatures s where s.notice_id = n.id and s.version = n.current_version and s.driver_name = nm))
      )
  ) q;
  return jsonb_build_object('ok', true, 'list', out);
end $$;

-- ---------- 6. 기사 화면 : 서명 제출 ----------
create or replace function public.edu_sign(p_driver text, p_car4 text, p_notice bigint, p_version int,
                                           p_agreed jsonb, p_sign_png text, p_device text, p_meta jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  nm text := trim(coalesce(p_driver, ''));
  today date := (now() at time zone 'Asia/Seoul')::date;
  car text; n public.edu_notices; v public.edu_notice_versions; req public.edu_resign_requests; sid bigint; t timestamptz;
begin
  car := public.edu_driver_vehicle(nm, p_car4);
  if car is null then return jsonb_build_object('ok', false, 'code', 'NOT_DRIVER'); end if;
  select * into n from public.edu_notices where id = p_notice and deleted_at is null for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'NO_NOTICE'); end if;
  if p_version is distinct from n.current_version then return jsonb_build_object('ok', false, 'code', 'NEW_VERSION'); end if;
  select * into v from public.edu_notice_versions where notice_id = n.id and version = n.current_version;
  select * into req from public.edu_resign_requests
    where notice_id = n.id and driver_name = nm and done_signature_id is null and cancelled_at is null;
  if req.id is null then
    if not (today between n.start_date and n.end_date) then return jsonb_build_object('ok', false, 'code', 'CLOSED'); end if;
    if not public.edu_is_target(n, nm) then return jsonb_build_object('ok', false, 'code', 'NOT_TARGET'); end if;
    if exists (select 1 from public.edu_signatures s where s.notice_id = n.id and s.version = n.current_version and s.driver_name = nm) then
      return jsonb_build_object('ok', true, 'code', 'ALREADY');
    end if;
  end if;
  if p_agreed is distinct from v.agree_items then return jsonb_build_object('ok', false, 'code', 'AGREE_ALL'); end if;
  if jsonb_array_length(v.photos) > 0 and coalesce((p_meta->>'photos_seen')::int, 0) < jsonb_array_length(v.photos) then
    return jsonb_build_object('ok', false, 'code', 'SEE_PHOTOS');      -- 교육 사진을 모두 봐야 함 (화면도 막지만 서버에서 한 번 더)
  end if;
  if coalesce(p_sign_png, '') not like 'data:image/png;base64,%' or length(p_sign_png) not between 500 and 200000 then
    return jsonb_build_object('ok', false, 'code', 'BAD_SIGN');
  end if;
  insert into public.edu_signatures (notice_id, version, driver_name, vehicle_no, agreed, sign_png, sign_sha, in_period, request_id, device, sign_meta)
  values (n.id, n.current_version, nm, car, p_agreed, p_sign_png, encode(sha256(convert_to(p_sign_png, 'UTF8')), 'hex'),
          today between n.start_date and n.end_date, req.id, left(p_device, 200),
          case when jsonb_typeof(p_meta) = 'object' and length(p_meta::text) < 500 then p_meta end)
  returning id, signed_at into sid, t;
  if req.id is not null then update public.edu_resign_requests set done_signature_id = sid where id = req.id; end if;
  return jsonb_build_object('ok', true, 'id', sid, 'signed_at', t);
end $$;

revoke execute on function public.edu_pending(text, text) from public;
revoke execute on function public.edu_sign(text, text, bigint, int, jsonb, text, text, jsonb) from public;
grant execute on function public.edu_pending(text, text) to anon, authenticated;
grant execute on function public.edu_sign(text, text, bigint, int, jsonb, text, text, jsonb) to anon, authenticated;

-- ---------- 7. 서명관리 화면 : 공지 하나의 기사별 현황 (직원만) ----------
--   자동 대상 = 게시 기간(오늘까지) 중 월임 배차가 한 번이라도 있는 기사 + 더한 기사 - 제외 기사
create or replace function public.edu_status(p_notice bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n public.edu_notices; today date := (now() at time zone 'Asia/Seoul')::date; out jsonb;
begin
  if not public.is_staff() then raise exception 'NOT_STAFF'; end if;
  select * into n from public.edu_notices where id = p_notice;
  if not found then return null; end if;
  with tg as (
    select distinct trim(d.driver_name) nm from public.dispatch_data d
     where n.target_mode = 'auto' and d.vehicle_type = '월임'
       and d.delivery_date between n.start_date and least(n.end_date, today) and trim(coalesce(d.driver_name, '')) <> ''
    union select unnest(n.target_names)
  ), lastsig as (
    select distinct on (s.driver_name) s.driver_name, s.id, s.version, s.signed_at, s.in_period, s.request_id, s.vehicle_no, s.sign_meta, s.review
      from public.edu_signatures s where s.notice_id = n.id order by s.driver_name, s.signed_at desc
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', t.nm,
           'excluded', (select e from jsonb_array_elements(n.excluded) e where e->>'name' = t.nm limit 1),
           'signature', case when ls.id is null then null else jsonb_build_object('id', ls.id, 'version', ls.version, 'signed_at', ls.signed_at, 'in_period', ls.in_period, 'by_request', ls.request_id is not null, 'vehicle_no', ls.vehicle_no, 'meta', ls.sign_meta, 'review', ls.review) end,
           'request', (select jsonb_build_object('id', r.id, 'reason', r.reason, 'due_date', r.due_date, 'requested_at', r.requested_at, 'requested_by', r.requested_by)
                         from public.edu_resign_requests r where r.notice_id = n.id and r.driver_name = t.nm and r.done_signature_id is null and r.cancelled_at is null)
         ) order by t.nm), '[]'::jsonb) into out
  from tg t left join lastsig ls on ls.driver_name = t.nm;
  return jsonb_build_object('notice_id', n.id, 'current_version', n.current_version, 'rows', out);
end $$;
revoke execute on function public.edu_status(bigint) from public, anon;
grant execute on function public.edu_status(bigint) to authenticated;

commit;
