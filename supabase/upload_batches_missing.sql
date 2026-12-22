-- 업로드 이력관리 비고 칸 (v2.26.12.057)
-- 배차 · 주문 업로드 때 '그대로 올리기'로 넘긴 미등록 매장 · 제품 목록을 그 업로드 기록에 남김
-- 형식: {"store":[{"row":3,"code":"20102","name":"...","dates":["2026-12-23"]}], "product":[...]}
-- 빈 칸 하나만 더함 (기존 칸 · 자료 · 권한은 그대로, 기존 행은 null). upload_batches 의 기존 잠금(RLS) 규칙이 그대로 적용됨.
set lock_timeout = '5s';
set statement_timeout = '60s';
alter table public.upload_batches add column if not exists missing jsonb;
comment on column public.upload_batches.missing is '업로드 때 경고를 넘기고 올린 미등록 매장(store) · 제품(product) 목록. 해결 여부는 화면에서 store_master · product_master 로 확인';

-- 되돌리기 (필요할 때만):
-- set lock_timeout = '5s'; alter table public.upload_batches drop column if exists missing;
