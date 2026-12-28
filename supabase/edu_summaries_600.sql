-- 서명부 교육 요약: 확인한 요약을 600자까지 (2026-12-28, 때때 v1.26.12.094 요약)
--  · 데스크탑 4B 가 답한 요약은 600자까지 쓸 수 있어 summary 칸 한도만 300 → 600 으로 넓힘
--  · 노트북 2B 답 · 직접 쓴 요약은 화면에서 그대로 300자까지
--  · 다른 칸 · 권한 · 자료는 바뀌지 않음
alter table public.edu_summaries drop constraint if exists edu_summaries_summary_check;
alter table public.edu_summaries add constraint edu_summaries_summary_check check (char_length(summary) <= 600);

-- 되돌리기 (600자 넘는 요약이 있으면 먼저 줄여야 함)
-- alter table public.edu_summaries drop constraint edu_summaries_summary_check;
-- alter table public.edu_summaries add constraint edu_summaries_summary_check check (char_length(summary) <= 300);
