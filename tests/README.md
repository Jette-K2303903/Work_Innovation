# 자동 점검 (tests)

사이트에는 올라가지 않는 점검용 폴더예요. Cloudflare 빌드는 `index.html`, `assets`, `driver`, `safety` 만 복사하므로 이 폴더는 배포와 관계없어요.

## 무엇을 보나요
- `syntax.test.js`: 모든 코드의 문법, 그리고 코드를 여러 파일로 나눴을 때 앞 파일이 뒤 파일의 함수를 바로 부르는 곳이 없는지
- `receipt-ai.test.js`: 비용 정산 › 영수증 업로드의 자동 읽기 연결(가짜 판독기로 빈 칸만 채우기 · 주황 표시 · 시간 초과 안내 · 사용 기록)
- `receipt-rules.test.mjs`: 폰 영수증 판독기 규칙(`assets/receipt-reader/rules.js`)이 합계를 맞게 고르는지 글줄만으로 확인
- `receipt-warm.test.mjs`: 홈페이지 접속 때 판독기 파일을 미리 받는 코드가 worker 와 같은 저장소 · 주소에 넣는지
- `receipt-photos.test.js`: 비용 정산 영수증 사진을 기한 있는 링크로 보여 주는지 · 엑셀 사진을 저장소에서 로그인 상태로 받는지 · 링크를 못 만들면 저장된 주소를 쓰는지
- `uh-photos.test.js`: 업로드 내역 › 다운로드가 사진이 있는 내역마다 시트에 사진을 넣는지 (목록만 엑셀로 내려가지 않는지)
- `restore-pick-order.test.js`: 업로드 내역 체크해서 골라 받기 · 골라 지우기, 연락처 끌어서 순서 바꾸기(순서 저장 · 검색 중 · 배송기사 탭 제외)
- `smoke.test.js`: 사이트를 가짜 브라우저(jsdom)에서 열어 사무실(PC · 휴대폰 모드)과 현장(비로그인) 메뉴를 모두 열고, 저장 · 삭제 · 업로드 · 다운로드가 아닌 버튼을 눌러 화면 오류가 0건인지

실제 서버(Supabase)에는 연결하지 않아요. `fake-supabase.js` 의 예시 데이터만 써요.

## 실행
GitHub 에서는 PR 을 올릴 때마다 `.github/workflows/checks.yml` 이 자동으로 실행해요.
내 컴퓨터에서 직접 돌리려면:

```
cd tests
npm ci
npm test
```
