// 폰 영수증 판독기 규칙(assets/receipt-reader/rules.js) 점검: 사진 없이 글줄만으로 합계 고르기 확인
// 원본은 ttaettae-brain ocr/receipt/receipt/extract.py, 같은 경우를 tests/test_rules.py 에서 옮김
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../assets/receipt-reader/rules.js', import.meta.url), 'utf8');
const { extract } = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
const DAY = '2026-12-23';
const page = (...L) => ({ lines: L.map((t, i) => ({ q: [[10, 40 * i], [400, 40 * i], [400, 40 * i + 28], [10, 40 * i + 28]], text: t, conf: .9 })) });
const cash = (...t) => { const o = page(...t); o.lines.forEach(l => l.alt = l.text); const f = extract(o, DAY).total; return [f.value, f.status]; };
let bad = 0;
const eq = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' ' + JSON.stringify(got)}`); };
eq(cash('합계 11,000', '합계 11,000', '합계 11,000', '총합계 33,000'), [11000, 'check'], '월별 명세서: 총합계 줄 금액이 다르면 확인 필요');
eq(cash('합계 50,000', '합계 50,000', '합계 50,000', '받을 금액 45,000'), [50000, 'check'], '받을 금액 줄 금액이 다르면 확인 필요');
eq(cash('합계 33,000', '총합계 33,000'), [33000, 'ok'], '총합계 줄 금액이 같으면 확인됨');
eq(cash('합계 38,000', '받은금액 50,000', '거스름돈 12,000'), [38000, 'ok'], '현금: 받은 돈 - 거스름돈');
eq(cash('합계 38,000', '받은금액 50,000')[0], 38000, '거스름돈 줄을 못 읽어도 받은 돈은 합계 아님');
eq(cash('김밥 38,000', '받은금액 50,000')[1], 'check', '합계 줄이 없으면 확인 필요');
eq(cash('상품가격 67,000', '할인금액 -800', '낼 돈 66,200')[0], 66200, '할인 뒤 금액');
eq(cash('공급가액 45,455', '부가세 4,545', '합계금액 50,000', '총 금액 50,000', '최종 결제금액 45,000')[0], 45000, '결제금액 줄이 반복된 정가보다 우선');
eq(cash('합계금액 50,000', '총금액 50,000', '받을금액 50,000', '신용카드 승인금액 45,000')[1], 'check', '승인금액이 다르면 확인 필요');
const f = extract(page('공급가 10,000', '부가세 1,000', '합계 11,000'), DAY);
eq([f.total.value, f.total.status, f.tax.value, f.tax.status], [11000, 'ok', 1000, 'ok'], '공급가 + 부가세 = 합계');
console.log(`\n판독기 규칙 점검 실패 ${bad}건`);
process.exit(bad ? 1 : 0);
