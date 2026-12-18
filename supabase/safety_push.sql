-- 안전관리 기사님 휴대폰 알림 (웹 푸시) · 홈 화면 아이콘 사용 기록
--  safety_app_seen   : 기사님이 홈 화면 아이콘 / 인터넷 앱으로 들어온 마지막 시각 · 기종 · 알림 권한
--  safety_push_subs  : 알림 받기 켠 휴대폰 (기사님 한 명이 여러 대 가능)
--  safety_push_queue : 보낼 알림 (miss = 마감+30분 미업로드 / revert = 사무실 미업로드 처리)
--  safety_push_keys  : 푸시 서명 키 (서버 함수만 읽음 · 처음 실행 때 서버가 만듦)
create table if not exists public.safety_app_seen (
  driver_name text primary key,
  platform text,
  icon_last_at timestamptz,
  browser_last_at timestamptz,
  perm text,
  updated_at timestamptz not null default now()
);
create table if not exists public.safety_push_subs (
  id bigserial primary key,
  driver_name text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  platform text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  gone_at timestamptz,
  last_status int
);
create index if not exists safety_push_subs_driver on public.safety_push_subs (driver_name);
create table if not exists public.safety_push_queue (
  id bigserial primary key,
  driver_name text not null,
  kind text not null,
  ref_date date not null,
  title text not null,
  body text not null,
  url text not null default './',
  not_before timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  result text,
  unique (driver_name, kind, ref_date)
);
create table if not exists public.safety_push_keys (
  id int primary key check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
alter table public.safety_app_seen enable row level security;
alter table public.safety_push_subs enable row level security;
alter table public.safety_push_queue enable row level security;
alter table public.safety_push_keys enable row level security;
revoke all on public.safety_app_seen, public.safety_push_subs, public.safety_push_queue, public.safety_push_keys from anon, authenticated;

-- 공개 키 (기사님 휴대폰이 알림 신청할 때 필요 · 공개해도 되는 값)
create or replace function public.safety_push_pubkey() returns text
language sql stable security definer set search_path = public as $$
  select public_key from public.safety_push_keys where id = 1
$$;

-- 기사님 로그인 때 기록 : 아이콘으로 열었는지 · 기종 · 알림 권한 → 이 휴대폰 알림 켜짐 여부
create or replace function public.safety_app_ping(p_driver text, p_icon boolean, p_platform text default null, p_perm text default null, p_endpoint text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nm text := left(trim(coalesce(p_driver, '')), 40); pl text := left(p_platform, 20); pm text := left(p_perm, 20);
begin
  if nm = '' then return jsonb_build_object('ok', false); end if;
  insert into public.safety_app_seen as s (driver_name, platform, icon_last_at, browser_last_at, perm, updated_at)
  values (nm, pl, case when p_icon then now() end, case when p_icon then null else now() end, case when p_icon then pm end, now())
  on conflict (driver_name) do update set
    platform = coalesce(excluded.platform, s.platform),
    icon_last_at = case when p_icon then now() else s.icon_last_at end,
    browser_last_at = case when p_icon then s.browser_last_at else now() end,
    perm = case when p_icon then coalesce(excluded.perm, s.perm) else s.perm end,
    updated_at = now();
  if p_icon and pm = 'denied' then
    update public.safety_push_subs set enabled = false, updated_at = now() where driver_name = nm and enabled;
  end if;
  return jsonb_build_object('ok', true, 'push_on',
    coalesce(p_endpoint, '') <> '' and exists (select 1 from public.safety_push_subs where endpoint = p_endpoint and driver_name = nm and enabled));
end $$;

-- 알림 받기 켜기 / 끄기
create or replace function public.safety_push_set(p_driver text, p_on boolean, p_endpoint text, p_p256dh text default null, p_auth text default null, p_platform text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nm text := left(trim(coalesce(p_driver, '')), 40);
begin
  if nm = '' or coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'BAD_REQUEST'; end if;
  if p_on then
    if coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' or length(p_p256dh) > 200 or length(p_auth) > 100 then raise exception 'BAD_REQUEST'; end if;
    insert into public.safety_push_subs as s (driver_name, endpoint, p256dh, auth, platform, enabled)
    values (nm, p_endpoint, p_p256dh, p_auth, left(p_platform, 20), true)
    on conflict (endpoint) do update set driver_name = excluded.driver_name, p256dh = excluded.p256dh, auth = excluded.auth,
      platform = coalesce(excluded.platform, s.platform), enabled = true, gone_at = null, updated_at = now();
    update public.safety_app_seen set perm = 'granted', updated_at = now() where driver_name = nm;
  else
    update public.safety_push_subs set enabled = false, updated_at = now() where endpoint = p_endpoint;
  end if;
  return jsonb_build_object('ok', true, 'on', p_on);
end $$;

-- 관리자 : 기사별 홈 화면 아이콘 · 알림 현황
create or replace function public.safety_push_status()
returns table (driver_name text, platform text, icon_last_at timestamptz, browser_last_at timestamptz, perm text, push_on boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(a.driver_name, b.driver_name), coalesce(b.platform, a.platform), a.icon_last_at, a.browser_last_at, a.perm, coalesce(b.on_, false)
  from public.safety_app_seen a
  full join (select s.driver_name, bool_or(s.enabled) on_, (array_agg(s.platform order by s.updated_at desc))[1] platform
             from public.safety_push_subs s group by s.driver_name) b on b.driver_name = a.driver_name
$$;

-- 서버(알림 보내는 함수)용 : 마감+30분 미업로드 알림을 만들고, 보낼 알림 목록을 돌려줌
create or replace function public.safety_push_collect() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; w jsonb; e text; we timestamp; hm text;
  now_l timestamp := (now() at time zone 'Asia/Seoul'); tday date := (now() at time zone 'Asia/Seoul')::date;
begin
  for r in select distinct s.driver_name from public.safety_push_subs s where s.enabled loop
    w := public.safety_window(r.driver_name); e := w->>'end';
    if e is null then continue; end if;
    we := tday + e::time;
    if now_l < we + interval '30 minutes' or now_l > we + interval '6 hours' then continue; end if;
    if not exists (select 1 from public.dispatch_data where delivery_date = tday and vehicle_type = '월임' and trim(driver_name) = r.driver_name) then continue; end if;
    if exists (select 1 from public.safety_uploads where driver_name = r.driver_name and upload_date = tday) then continue; end if;
    if exists (select 1 from public.safety_exceptions x where trim(x.driver_name) = r.driver_name and tday between x.start_date and coalesce(x.end_date, x.start_date)) then continue; end if;
    hm := split_part(e, ':', 1)::int || '시' || case when split_part(e, ':', 2) <> '00' then ' ' || split_part(e, ':', 2)::int || '분' else '' end;
    insert into public.safety_push_queue (driver_name, kind, ref_date, title, body, url)
    values (r.driver_name, 'miss', tday, '오늘 차량 사진이 올라오지 않았어요.', '내일 ' || hm || '까지 올려 주세요.', './')
    on conflict (driver_name, kind, ref_date) do nothing;
  end loop;
  -- 다시 올려서 미업로드 기록이 지워진 날은 보내지 않음
  update public.safety_push_queue q set sent_at = now(), result = 'cancelled'
  where q.sent_at is null and q.kind = 'revert'
    and not exists (select 1 from public.safety_upload_deletions d where d.driver_name = q.driver_name and d.upload_date = q.ref_date);
  return coalesce((
    select jsonb_agg(jsonb_build_object('qid', q.id, 'sid', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'title', q.title, 'body', q.body, 'url', q.url, 'tag', q.kind || '-' || q.ref_date))
    from public.safety_push_queue q join public.safety_push_subs s on s.driver_name = q.driver_name and s.enabled
    where q.sent_at is null and q.not_before <= now() and q.created_at > now() - interval '2 days' and q.attempts < 5), '[]'::jsonb);
end $$;

-- 서버용 : 보낸 결과 기록 (404/410 = 휴대폰에서 알림이 꺼지거나 아이콘이 지워짐 → 꺼짐 처리)
create or replace function public.safety_push_done(p_results jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0;
begin
  for x in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    update public.safety_push_subs set last_status = (x->>'status')::int,
      enabled = case when (x->>'status') in ('404', '410') then false else enabled end,
      gone_at = case when (x->>'status') in ('404', '410') then now() else gone_at end, updated_at = now()
    where id = (x->>'sid')::bigint;
    if (x->>'ok')::boolean then n := n + 1; end if;
  end loop;
  update public.safety_push_queue q set
    sent_at = case when exists (select 1 from jsonb_array_elements(p_results) y where (y->>'qid')::bigint = q.id and ((y->>'ok')::boolean or (y->>'status') in ('404', '410')))
                   or q.attempts + 1 >= 5 then now() else null end,
    attempts = q.attempts + 1,
    result = (select string_agg(coalesce(y->>'status', '?'), ',') from jsonb_array_elements(p_results) y where (y->>'qid')::bigint = q.id)
  where q.id in (select distinct (y->>'qid')::bigint from jsonb_array_elements(p_results) y);
  return n;
end $$;

-- 사무실에서 미업로드로 되돌리면 알림 예약 (밤 21시~아침 7시는 7시에 보냄)
create or replace function public.safety_revert_upload(p_id bigint, p_by text, p_reason text DEFAULT NULL::text, p_marks jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare r public.safety_uploads; nid bigint; now_l timestamp := (now() at time zone 'Asia/Seoul'); nb timestamptz;
begin
  select * into r from public.safety_uploads where id = p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.safety_upload_deletions (upload_id, driver_name, vehicle_no, upload_date, photo_urls, photo_meta, uploaded_at, reason, marks, deleted_by)
  values (r.id, r.driver_name, r.vehicle_no, r.upload_date, r.photo_urls, r.photo_meta, r.created_at, nullif(trim(coalesce(p_reason, '')), ''),
          case when jsonb_typeof(p_marks) = 'array' then p_marks else null end, coalesce(nullif(p_by, ''), '사무실'))
  returning id into nid;
  delete from public.safety_uploads where id = p_id;
  nb := case when extract(hour from now_l) >= 21 then ((now_l::date + 1) + time '07:00') at time zone 'Asia/Seoul'
             when extract(hour from now_l) < 7 then (now_l::date + time '07:00') at time zone 'Asia/Seoul'
             else now() end;
  insert into public.safety_push_queue (driver_name, kind, ref_date, title, body, url, not_before)
  values (r.driver_name, 'revert', r.upload_date, to_char(r.upload_date, 'MM/DD') || ' 사진이 미업로드로 바뀌었어요.', '눌러서 사유를 확인해 주세요.', './?rv=1', nb)
  on conflict (driver_name, kind, ref_date) do update set not_before = excluded.not_before, created_at = now(), sent_at = null, attempts = 0, result = null;
  return jsonb_build_object('ok', true, 'id', nid, 'driver', r.driver_name, 'date', r.upload_date);
end $function$;

revoke all on function public.safety_push_collect(), public.safety_push_done(jsonb) from public, anon, authenticated;
grant execute on function public.safety_push_collect(), public.safety_push_done(jsonb) to service_role;
grant execute on function public.safety_push_pubkey(), public.safety_app_ping(text, boolean, text, text, text),
  public.safety_push_set(text, boolean, text, text, text, text), public.safety_push_status() to anon, authenticated;

-- (v043) 기사 활동 기록 : safety_activity_log · safety_log(기사 화면) · safety_log_day(관리자) · 90일 보관 (cron safety-activity-log-purge)
--  실제 적용 SQL 은 Supabase 마이그레이션 safety_activity_log 참고
