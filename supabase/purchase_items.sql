-- =====================================================================
-- 비용 관리 > 비용 정산 목록 > 물품 구매 관리 : 구매처 · 물품 · 구매 기록 표와 물품 사진 저장소
-- 새 표 3개와 새 저장소 1개를 만들기만 함 (기존 표 · 데이터는 건드리지 않음)
-- Supabase > SQL Editor 에 전체 붙여넣고 Run 한 번 (여러 번 실행해도 안전)
-- 권한은 지금의 비용 · 영수증 표와 같음 (공용 로그인 3단계 잠금 때 함께 잠금 : shared_login_3_lock.sql)
-- 되돌리기 : 맨 아래 [되돌리기] (표 3개 · 저장소를 지움 → 그 안의 물품 · 구매 기록 · 사진도 지워짐)
-- =====================================================================
set lock_timeout = '5s';
set statement_timeout = '60s';

-- 구매처 : 사는 방법(쇼핑몰 shop · 계약 MRO mro · 메일 발주 mail), 메일 발주 양식(받는 사람 · 참조 · 제목 · 내용)
create table if not exists public.purchase_vendors (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  method     text not null default 'shop' check (method in ('shop', 'mro', 'mail')),
  domain     text,                          -- 사이트 주소 (예: coupang.com) : 물품 링크에서 구매처를 알아볼 때 씀
  note       text,
  mail       jsonb not null default '{}'::jsonb,   -- { to:[{name,email}], cc:[{name,email}], subject, body, gap, gap_bottom }
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 물품 : 사진(원본 + 작은 사진), 규격, 구매 방법, 구매처, 상품 링크, 단가(구매 기록이 없을 때 쓰는 값), 메일 발주 기본 수량
create table if not exists public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  spec         text,
  unit         text,
  method       text not null default 'shop' check (method in ('shop', 'mro', 'mail')),
  vendor_id    uuid references public.purchase_vendors(id) on delete set null,
  link         text,
  price        numeric not null default 0,
  order_qty    numeric,
  account_name text,
  memo         text,
  photos       jsonb not null default '[]'::jsonb,  -- [{ path, thumb_path, url, thumb_url, name }]
  created_by   text,
  deleted_at   timestamptz,                         -- 지운 물품 (구매 기록에는 이름이 그대로 남음)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 구매 기록 : 한 번 산 것 = 한 건. MRO 처럼 한 주문 링크에 여러 물품이면 lines 에 여러 줄 (줄마다 단가)
create table if not exists public.purchase_orders (
  id          uuid primary key default gen_random_uuid(),
  buy_date    date not null,
  vendor_id   uuid references public.purchase_vendors(id) on delete set null,
  vendor_name text,                          -- 저장할 때의 구매처 이름
  method      text not null default 'shop' check (method in ('shop', 'mro', 'mail')),
  buyer       text,
  link        text,                          -- 구매 링크 · MRO 주문서 링크 (한 개)
  lines       jsonb not null default '[]'::jsonb,   -- [{ item_id, name, spec, unit, qty, price }]
  total       numeric not null default 0,
  receipt_id  uuid,                          -- 연결한 비용 정산 건 (expense_receipts.id) · 정산 건을 지워도 구매 기록은 남음
  memo        text,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists purchase_orders_buy_date_idx on public.purchase_orders (buy_date desc);
create index if not exists purchase_orders_receipt_idx on public.purchase_orders (receipt_id) where receipt_id is not null;
create index if not exists purchase_items_vendor_idx on public.purchase_items (vendor_id);

-- 권한 (지금의 expense_receipts 와 같음)
do $$
declare t text;
begin
  foreach t in array array['purchase_vendors', 'purchase_items', 'purchase_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to anon, authenticated with check (true)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to anon, authenticated using (true) with check (true)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to anon, authenticated using (true)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated', t);
  end loop;
end $$;

-- 물품 사진 저장소 (영수증 사진 expense-receipts 와 같은 설정 : 공개 읽기, 5MB, jpg · png · webp)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purchase-items', 'purchase-items', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "purchase items select" on storage.objects;
drop policy if exists "purchase items insert" on storage.objects;
drop policy if exists "purchase items delete" on storage.objects;
create policy "purchase items select" on storage.objects for select to anon, authenticated using (bucket_id = 'purchase-items');
create policy "purchase items insert" on storage.objects for insert to anon, authenticated with check (bucket_id = 'purchase-items');
create policy "purchase items delete" on storage.objects for delete to anon, authenticated using (bucket_id = 'purchase-items');

notify pgrst, 'reload schema';

-- ===================== [되돌리기] (필요할 때만, 주석을 풀고 실행) =====================
-- set lock_timeout = '5s';
-- drop policy if exists "purchase items select" on storage.objects;
-- drop policy if exists "purchase items insert" on storage.objects;
-- drop policy if exists "purchase items delete" on storage.objects;
-- -- 저장소 안의 사진은 Supabase 대시보드 > Storage > purchase-items 에서 먼저 비운 뒤 지움
-- delete from storage.buckets where id = 'purchase-items';
-- drop table if exists public.purchase_orders;
-- drop table if exists public.purchase_items;
-- drop table if exists public.purchase_vendors;
-- notify pgrst, 'reload schema';
