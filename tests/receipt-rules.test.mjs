// 폰 영수증 판독기 규칙(assets/receipt-reader/rules.js) 점검: 사진 없이 글줄만으로 합계 고르기 확인
// 원본은 ttaettae-brain ocr/receipt/receipt/extract.py, 같은 경우를 tests/test_rules.py 에서 옮김
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../assets/receipt-reader/rules.js', import.meta.url), 'utf8');
const { extract, amounts, readFields } = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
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
// 2026-12-28 다우데이타 매출전표(글자 사이가 벌어진 단말기 글씨): ttaettae-brain claude/receipt-phone-test 4a64ae4 · 7e8316f
eq(amounts('합 계 108:000원'), [108000], '쉼표를 쌍점으로 읽은 금액');
eq(amounts('합계 98. | 182원'), [98182], '두 조각으로 갈라진 금액');
eq(amounts('합계 .818원 000원'), [], "'.818원' · '000원' 조각은 금액이 아님");
const vend = c => { const o = page('상호: 밀양한우식당', '합계 11,000'); o.lines[0].conf = c; return extract(o, DAY).vendor; };
eq([vend(.9).value, vend(.9).status], ['밀양한우식당', 'check'], '가게 이름이 또렷하면 값을 냄');
eq([vend(.6).value, vend(.6).why], [null, '때때가 읽지 못했어요.'], '가게 이름이 흐리면(0.85 미만) 값 없이 안내');
const fake = pages => { const calls = []; return { calls, read: async (im, step, narrow = 1, turned) => { calls.push([narrow, turned]); return { ...pages[calls.length - 1], turned: 90, sec: 5 }; } }; };
let r = fake([page('공급가 10,000', '부가세 1,000', '합계 11,000')]), g = await readFields(r, {}, DAY, () => {});
eq([r.calls.length, g.f.total.value, !!g.o.twice], [1, 11000, false], '합계를 확인하면 한 번만 읽음');
r = fake([page('2026-12-23', '승인번호 12345678'), page('공급가 98,347', '부가세 9,835', '합 계 108:182원')]); g = await readFields(r, {}, DAY, () => {});
eq([r.calls, g.f.total.value, g.f.total.status, g.o.twice, g.o.sec], [[[1, undefined], [.55, 90]], 108182, 'ok', true, 10], '합계를 못 찾으면 가로를 좁혀 한 번 더 읽음(방향은 앞서 본 대로)');
console.log(`\n판독기 규칙 점검 실패 ${bad}건`);
process.exit(bad ? 1 : 0);
