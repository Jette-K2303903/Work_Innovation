-- =====================================================================
-- 영수증 사진 저장소 비공개로 바꾸기 (영수증 사진 저장소 비공개 전환 ④단계)
-- 하는 일 : expense-receipts 저장소의 '공개' 표시를 끕니다. 그 뒤로는 공개 주소(/object/public/expense-receipts/...)가 열리지 않고,
--           로그인한 화면이 만든 기한 있는 링크 · 저장소 바로 받기 · 비공개 키로만 사진을 볼 수 있습니다. 사진 파일과 DB 는 그대로입니다.
-- 실행 전 : ① 비용 정산 화면 수정(v2.26.12.087) 배포 · ② 노트북 영수증 시험 비공개 키 전환 · ③ receipt_lock.sql 적용 (권장 순서)
--           이미 받은 '사진 넣은 엑셀'은 그대로 열립니다. 예전 '사진 링크 엑셀'의 링크는 더는 안 열립니다.
-- 대시보드로 할 때 : Storage › expense-receipts › Edit bucket › Public bucket 끄기 (아래 SQL 과 같음)
-- 되돌리기 : receipt_bucket_private_rollback.sql (공개로 다시 켜면 예전 주소가 바로 다시 열림)
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
update storage.buckets set public = false where id = 'expense-receipts';
commit;

-- 확인 : select id, public from storage.buckets where id = 'expense-receipts';   -- public = false
