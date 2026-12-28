-- 영수증 사진 저장소 다시 공개로 (receipt_bucket_private.sql 되돌리기)
-- 대시보드로 할 때 : Storage › expense-receipts › Edit bucket › Public bucket 켜기
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
update storage.buckets set public = true where id = 'expense-receipts';
commit;
-- 확인 : select id, public from storage.buckets where id = 'expense-receipts';   -- public = true
