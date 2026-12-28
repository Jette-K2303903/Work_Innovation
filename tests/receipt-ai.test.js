// 영수증 자동 읽기(비용 정산 › 영수증 업로드) 연결 점검
// - 실제 판독기(모델 · wasm) 대신 같은 모양의 가짜 판독기를 끼워, 화면 쪽 동작만 확인
//   빈 칸만 채우기 · 주황 표시 · 직원이 고친 칸 안 덮기 · 참고 정보 · 시간 초과 안내 · 초기화 · 사용 기록
const { openSite } = require('./load-site.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, name) => { console.log(`${cond ? '✓' : '✗'} ${name}`); if (!cond) fail++; };

const FIELDS = {
  date: { value: '2026-12-20', status: 'ok', why: '사진에 적힌 날짜' },
  total: { value: 11000, status: 'ok', why: '공급가 + 부가세 = 합계로 확인' },
  tax: { value: 1000, status: 'ok', why: '' },
  biz: { value: '1234567890', status: 'ok', why: '' },
  appr: { value: '00012345', status: 'check', why: '카드 결제 구역에 있는 8자리예요' },
  vendor: { value: '예시가게', status: 'check', why: '상호 이름표 옆 글자', conf: 0.93 },
};

(async () => {
  const { dom, errs } = openSite();
  const w = dom.window;
  await wait(1500);
  // 판독기를 쓸 수 있는 브라우저처럼 + 긴 기다림은 빨리 (시간 초과 점검용)
  w.Worker = function () {}; w.createImageBitmap = () => Promise.resolve({}); w.WebAssembly = WebAssembly;
  const st = w.setTimeout.bind(w); w.setTimeout = (f, ms, ...a) => st(f, ms >= 10000 ? ms / 200 : ms, ...a);
  const fake = { mode: 'ok', reads: 0, closed: 0, vendor: null,
    prepare: async () => ({ threads: 1 }),
    read: async () => { fake.reads++; if (fake.mode === 'hang') return new Promise(() => {}); await wait(30); const f = JSON.parse(JSON.stringify(FIELDS)); if (fake.vendor) f.vendor = fake.vendor; return { fields: f, sec: 2.5 }; },
    close: () => { fake.closed++; } };
  w.costAiMod = () => Promise.resolve(fake);
  const logs = [];
  w.__aiLogs = logs;
  w.eval(`(() => { const f = supabaseClient.from.bind(supabaseClient); supabaseClient.from = t => t === 'receipt_ai_log' ? { insert: r => { __aiLogs.push(r); return Promise.resolve({ error: null }); } } : f(t); })()`);
  w.eval(`isLoggedIn=true; currentRole='office'; officeDisplayMode='mobile'; applyRoleState(); renderDynamicNavMenus(); navGo('menu-cost-receipt');`);
  await wait(400);
  const $ = id => w.document.getElementById(id);
  const ring = id => ($(id).closest('.rounded-xl').style.boxShadow || '').includes('255, 149, 0') || ($(id).closest('.rounded-xl').style.boxShadow || '').toLowerCase().includes('#ff9500');
  const tag = id => { const t = $(id).closest('.rounded-xl').querySelector('.cost-ai-tag'); return t ? t.textContent : ''; };
  const pic = () => new w.File([Buffer.from('fake')], 'r.jpg', { type: 'image/jpeg' });

  // 0) 영수증 탭을 바로 열어도 결제카드 목록이 채워짐 (카드를 불러온 뒤 다시 채움)
  const cardOpts = () => [...$('costRcCard').options].map(o => o.value);
  ok(cardOpts().includes('k1') && cardOpts().includes('k2') && cardOpts().includes('cash'), '영수증 탭 바로 열기: 결제카드 목록에 등록 카드가 있음');
  w.eval(`document.getElementById('costRcCard').value = ''; costRcPendingCard = 'k2'; costRcRefreshOptions();`);
  ok($('costRcCard').value === 'k2' && w.eval('costRcPendingCard') === '', '되살린 결제카드는 목록을 불러온 뒤 고름');
  $('costRcCard').value = '';

  // 1) 빈 칸 채우기
  w.costAddFiles([pic()]);
  await wait(300);
  ok($('costRcDate').value === '2026-12-20', '거래일자 채움');
  ok($('costRcVendor').value === '예시가게', '거래처명 채움');
  ok($('costRcTotal').value === '11,000', '합계금액 채움 (천 단위 쉼표)');
  ok($('costRcSupply').textContent === '10,000' && $('costRcVat').textContent === '1,000', '공급가액 · 부가세 자동 계산 갱신');
  ok(ring('costRcDate') && ring('costRcVendor') && ring('costRcTotal'), '채운 칸 주황 테두리');
  ok(tag('costRcVendor') === '확인 필요' && tag('costRcTotal') === '자동', '가게 이름은 확인 필요, 합계는 자동 표시');
  ok(!$('costRcAccount').value && !$('costRcCard').value, '비용 계정 · 결제카드는 안 채움');
  const ex = $('costAiExtra').textContent;
  ok(!$('costAiExtra').classList.contains('hidden') && ex.includes('123-45-67890') && ex.includes('00012345') && ex.includes('1,000원'), '사업자번호 · 승인번호(앞 0 그대로) · 부가세 참고 표시');
  ok(/채웠어요/.test($('costAiStatus').textContent), '채움 안내 글');
  ok(logs.some(l => l.kind === 'read' && l.read_sec === 2.5 && l.status.vendor === 'check' && l.ai.total === 11000 && !('biz' in l.ai)), '사용 기록: 읽은 시간 · 칸 상태 · 판독값(저장 칸만)');

  // 2) 직원이 고치면 주황 표시 지움, 저장 때 고친 값 기록
  $('costRcVendor').value = '예시가게 본점';
  $('costRcVendor').dispatchEvent(new w.Event('input'));
  w.eval(`costAiTouched('costRcVendor')`);       // jsdom 이벤트는 isTrusted=false 라 직접 부름
  ok(!ring('costRcVendor') && !tag('costRcVendor'), '고친 칸 주황 표시 지움');
  w.eval(`costAiLogSave({ id: '00000000-0000-0000-0000-000000000001', date: '2026-12-20', vendor: '예시가게 본점', total: 11000 })`);
  await wait(50);
  const sv = logs.find(l => l.kind === 'save');
  ok(sv && sv.changed_count === 1 && sv.changed.vendor && sv.changed.vendor.ai === '예시가게' && sv.changed.vendor.saved === '예시가게 본점', '사용 기록: 판독값 → 저장값 (고친 칸만)');
  ok(sv && sv.form_id && logs.filter(l => l.form_id === sv.form_id).length >= 2, '읽기 · 저장 기록이 같은 입력으로 묶임');

  // 3) 초기화하면 표시 · 참고 정보 지움
  w.costRcReset(false);
  await wait(50);
  ok(!ring('costRcDate') && $('costAiExtra').classList.contains('hidden') && $('costAiStatus').classList.contains('hidden'), '초기화하면 표시 지움');

  // 4) 직원이 먼저 적은 칸은 덮지 않음
  $('costRcVendor').value = '직접 쓴 가게';
  w.eval(`costAiTouched('costRcVendor')`);
  w.costAddFiles([pic()]);
  await wait(300);
  ok($('costRcVendor').value === '직접 쓴 가게' && !ring('costRcVendor'), '직원이 적은 칸은 그대로');
  ok($('costRcTotal').value === '11,000', '빈 칸은 채움');
  w.costRcReset(false); await wait(50);

  // 4-2) 가게 이름 또렷함이 기준(0.85)보다 낮으면: 칸은 비우고 '때때가 읽지 못했어요.'만
  const unread = () => { const t = $('costRcVendor').closest('.rounded-xl').querySelector('.cost-ai-unread'); return t ? t.textContent : ''; };
  fake.vendor = { value: '흐린가게', status: 'check', why: '', conf: 0.62 };
  w.costAddFiles([pic()]);
  await wait(300);
  ok(!$('costRcVendor').value && unread() === '때때가 읽지 못했어요.' && !ring('costRcVendor'), '또렷함 0.62: 가게 이름 칸 비움 · 읽지 못했어요 표시');
  ok($('costRcTotal').value === '11,000', '다른 칸은 그대로 채움');
  ok(logs.some(l => l.kind === 'read' && l.ai && l.ai.vendor_conf === 0.62 && l.ai.vendor_shown === false), '사용 기록: 가게 이름 또렷함 · 안 채움');
  $('costRcVendor').value = '직원이 쓴 가게'; w.eval(`costAiTouched('costRcVendor')`);
  ok(!unread(), '직원이 적으면 안내 사라짐');
  w.eval(`costAiLogSave({ id: '00000000-0000-0000-0000-000000000002', date: '2026-12-20', vendor: '직원이 쓴 가게', total: 11000 })`);
  await wait(50);
  const sv2 = logs.filter(l => l.kind === 'save').pop();
  ok(sv2 && sv2.ai.vendor_conf === 0.62 && sv2.ai.vendor_shown === false && sv2.ai.vendor === '흐린가게', '사용 기록: 안 채운 판독값과 저장값 비교');
  w.costRcReset(false); await wait(50);
  ok(!unread(), '초기화하면 안내 지움');
  fake.vendor = { value: null, status: 'none', why: '상호를 못 찾았어요' };
  w.costAddFiles([pic()]); await wait(300);
  ok(!$('costRcVendor').value && unread() === '때때가 읽지 못했어요.', '가게 이름 못 찾음: 읽지 못했어요 표시');
  w.costRcReset(false); await wait(50);
  fake.vendor = { value: '점수없는가게', status: 'check', why: '' };
  w.costAddFiles([pic()]); await wait(300);
  ok(!$('costRcVendor').value && unread(), '또렷함 점수가 없으면 채우지 않음');
  w.costRcReset(false); await wait(50);
  fake.vendor = null;

  // 5) 시간 안에 결과가 없으면 직접 입력 안내 + 판독기 끄기
  fake.mode = 'hang';
  w.costAddFiles([pic()]);
  await wait(60);
  ok($('costAiStatus').textContent.trim() === '영수증을 읽는 중이에요.', "읽는 동안 안내는 '영수증을 읽는 중이에요.'만");
  await wait(440);
  ok(/오래 걸려/.test($('costAiStatus').textContent) && !$('costRcTotal').value, '시간 초과: 직접 입력 안내, 칸은 비움');
  ok(fake.closed >= 1, '시간 초과: 판독기 끔(메모리 돌려줌)');
  ok(logs.some(l => l.kind === 'fail' && l.error === 'read-timeout'), '사용 기록: 시간 초과');
  w.costRcReset(false); await wait(50);

  // 6) 판독기를 켤 수 없는 기기: 안내만, 오류 화면 없음
  fake.mode = 'ok';
  w.eval(`costAi.failed = false;`);
  w.costAiMod = () => Promise.reject(new Error('unsupported'));
  w.costAddFiles([pic()]);
  await wait(300);
  ok(/쓸 수 없어요|못 읽었어요/.test($('costAiStatus').textContent), '판독기 실패: 직접 입력 안내');
  w.costAddFiles([pic()]);
  await wait(200);
  ok(w.eval('costRcPhotos.length') === 2, '사진 등록은 그대로 됨');

  // 7) 다른 탭으로 가면 판독기 끔
  w.__fake = fake; w.costAiMod = () => Promise.resolve(fake); w.eval(`costAi.failed = false; costAi.mod = Promise.resolve(__fake)`);
  const c0 = fake.closed;
  w.eval(`switchCostTab('list')`); await wait(50);
  ok(fake.closed > c0, '다른 탭으로 가면 판독기 끔');

  // 8) 홈페이지 접속 때 판독기 파일 미리 받기 (메모리에는 안 올림)
  w.caches = {}; const warmCalls = { n: 0 };
  w.costAiPhoneMod = () => Promise.resolve({ warm: async () => { warmCalls.n++; return { ok: true, got: 4 }; } });
  w.eval(`costAi.failed = false; costAiWarmState = ''; sessionStorage.removeItem('rr_warm');`);
  w.eval(`isLoggedIn=false; currentRole='field'; applyRoleState();`); await wait(300);
  ok(warmCalls.n === 0 && w.eval('costAiWarmState') === '', '로그인 전에는 받지 않음');
  w.eval(`isLoggedIn=true; currentRole='office'; applyRoleState();`);
  ok(w.eval('costAiWarmState') === 'wait' && warmCalls.n === 0, '로그인하면 첫 화면 뒤로 미뤄 둠');
  await wait(4600);                               // 첫 화면 뒤 4초 기다린 다음
  ok(warmCalls.n === 1 && w.eval('costAiWarmState') === 'done' && w.sessionStorage.getItem('rr_warm') === w.eval('COST_AI_MODULE'), '한가할 때 한 번 받음');
  w.eval(`applyRoleState(); costAiWarmState = ''; costAiWarm();`); await wait(400);
  ok(warmCalls.n === 1, '같은 접속에서는 다시 받지 않음');
  w.eval(`costAiWarmState = ''; sessionStorage.removeItem('rr_warm');`);
  Object.defineProperty(w.navigator, 'connection', { value: { saveData: true }, configurable: true });
  w.eval(`costAiWarm();`); await wait(400);
  ok(warmCalls.n === 1 && w.eval('costAiWarmState') === '', '데이터 절약 모드면 받지 않음');
  Object.defineProperty(w.navigator, 'connection', { value: undefined, configurable: true });

  ok(errs.length === 0, `화면 오류 0건${errs.length ? ' (' + errs.slice(0, 3).join(' / ') + ')' : ''}`);
  console.log(`\n영수증 자동 읽기 점검 실패 ${fail}건`);
  process.exit(fail ? 1 : 0);
})();
